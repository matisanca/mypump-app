/* =============================================================
   app.js — MyPump: módulos de lógica del cliente
   ============================================================= */

window.MyPump = {};

/* ---- FOOD SWAP ----
 * Política (decidida con Mati):
 *  - Misma categoría (no cross — proteína por proteína, etc.)
 *  - Mismo macro dominante
 *  - kcal ratio estrecho (±10%) → "macros muy parecidos"
 *  - REGLA ANTI-REDUCCIÓN DE PROTEÍNA: el sustituto no puede tener
 *    significativamente menos prot que el original (tolerancia 10%
 *    para no devolver lista vacía). Esto preserva la prot total del día.
 *  - Top 30 (era 6) → habilita búsqueda libre y "dieta flexible".
 *  - qty calculada para matchear el macro dominante en gramos.
 *  - Incluye custom foods del cliente (push al MYPUMP_FOOD_DB al login).
 */
window.MyPump.foodSwap = {

  // Staples disponibles en CUALQUIER país (clientes internacionales, ej. Egipto).
  // Keywords en minúsculas y sin tilde; un alimento es "universal" si su nombre
  // matchea alguno como palabra (\b...\b → "pan" no matchea "panceta"). Estos
  // NUNCA se filtran por kcal/proteína en findSubstitutes (se garantiza que
  // aparezcan) y la UI los destaca arriba. Editable por Mati: qué se considera
  // "universal" es una decisión de coaching.
  _UNIVERSAL: [
    // proteína — pollo, pavo, huevo, pescado blanco/atún, y CORTES DE RES.
    // (Pedido de Gerardo/Egipto: res en distintos cortes + pescado tipo sea bass.
    //  El cerdo NO entra: no se consigue en muchos países → no es "universal".)
    'pechuga de pollo','muslo de pollo','pollo entero','pavo pechuga',
    'huevo entero','clara de huevo',
    'atun al natural','merluza','lenguado','salmon','trucha',
    'carne vacuna picada','nalga','cuadril','lomo vacuno','bife de chorizo','bife de costilla','asado de tira','vacio','entrana','paleta vacuna','matambre',
    // lácteo
    'leche','yogur','queso cottage','queso mozzarella','ricota',
    // carbohidrato (incluye legumbres: en este código son carbo, pero son
    // fuente proteica universal — aparecen al swapear un carbo)
    'arroz blanco','arroz integral','avena','pan','papa','patata','lentejas','garbanzos','porotos','fideos',
    // grasa
    'aceite de oliva','palta','aguacate','mani','almendras','nueces',
    // fruta/verdura
    'banana','manzana','naranja','tomate','zanahoria','cebolla','lechuga','espinaca',
  ],

  _isUniversal(name) {
    if (!this._uniRe) this._uniRe = new RegExp('\\b(' + this._UNIVERSAL.join('|') + ')\\b');
    return this._uniRe.test(this._norm(name));
  },

  _norm(name) {
    return (name || '').toLowerCase()
      .replace(/[áàäâã]/g,'a').replace(/[éèëê]/g,'e').replace(/[íìïî]/g,'i')
      .replace(/[óòöôõ]/g,'o').replace(/[úùüû]/g,'u').replace(/ñ/g,'n');
  },

  // Etiqueta en inglés para clientes internacionales (Gerardo, Egipto: "usa
  // nombres en inglés"). Se muestra SOLO en las cards universales. Orden:
  // específico → general (la primera keyword que matchea gana).
  _EN: [
    ['carne vacuna picada (magra', 'Lean ground beef (90/10)'],
    ['carne vacuna picada (comun', 'Ground beef (80/20)'],
    ['carne vacuna picada',        'Ground beef'],
    ['nalga',          'Beef round / topside'],
    ['cuadril',        'Beef rump'],
    ['lomo vacuno',    'Beef tenderloin'],
    ['bife de chorizo','Beef sirloin'],
    ['bife de costilla','Beef rib steak'],
    ['asado de tira',  'Beef short ribs'],
    ['vacio',          'Beef flank steak'],
    ['entrana',        'Beef skirt steak'],
    ['paleta vacuna',  'Beef shoulder / chuck'],
    ['matambre',       'Beef flank (matambre)'],
    ['pechuga de pollo','Chicken breast'],
    ['muslo de pollo', 'Chicken thigh'],
    ['pollo entero',   'Whole chicken'],
    ['pavo pechuga',   'Turkey breast'],
    ['clara de huevo', 'Egg whites'],
    ['huevo entero',   'Whole egg'],
    ['atun al natural','Canned tuna (in water)'],
    ['merluza',        'White fish (hake / sea bass)'],
    ['lenguado',       'White fish (sole)'],
    ['salmon',         'Salmon'],
    ['trucha',         'Trout'],
    ['leche',          'Milk'],
    ['yogur',          'Yogurt'],
    ['queso cottage',  'Cottage cheese'],
    ['queso mozzarella','Mozzarella'],
    ['ricota',         'Ricotta'],
    ['arroz',          'Rice'],
    ['avena',          'Oats'],
    ['fideos',         'Pasta'],
    ['pan',            'Bread'],
    ['papa',           'Potato'],
    ['patata',         'Potato'],
    ['lentejas',       'Lentils'],
    ['garbanzos',      'Chickpeas'],
    ['porotos',        'Beans'],
    ['aceite de oliva','Olive oil'],
    ['palta',          'Avocado'],
    ['aguacate',       'Avocado'],
    ['mani',           'Peanut'],
    ['almendras',      'Almonds'],
    ['nueces',         'Walnuts'],
    ['banana',         'Banana'],
    ['manzana',        'Apple'],
    ['naranja',        'Orange'],
    ['tomate',         'Tomato'],
    ['zanahoria',      'Carrot'],
    ['cebolla',        'Onion'],
    ['lechuga',        'Lettuce'],
    ['espinaca',       'Spinach'],
  ],

  _enLabel(name) {
    const n = this._norm(name);
    for (const [k, en] of this._EN) { if (n.includes(k)) return en; }
    return '';
  },

  // Grupos de exclusión por preferencia del cliente (window.MYPUMP_PREFS.excluir,
  // tags que vienen de mypump_cliente_prefs). El regex corre sobre el nombre
  // normalizado (sin tilde). Sumar un grupo nuevo = agregar acá, sin migración.
  // Ojo: 'chorizo' es sausage de cerdo, pero "Bife de chorizo" es CORTE DE RES.
  // Antes usábamos lookbehind (?<!bife de ) para no excluirlo, pero el lookbehind
  // ROMPE en Safari iOS < 16.4 (SyntaxError al parsear app.js → se cae la app en
  // iPhones viejos). Solución iOS-safe: matchear 'chorizo fresco' (el ítem de
  // cerdo real del catálogo), que nunca colisiona con "Bife de chorizo".
  _EXCLUDE_GROUPS: {
    cerdo:    /\bcerdo\b|lechon|bondiola|\bpanceta\b|\btocino\b|\bjamon\b|\bsalame\b|\bsalami\b|chorizo fresco|longaniza|morcilla|salchicha|mortadela|prosciutto|pancetta|\bbacon\b/,
    mariscos: /langostino|camaron|\bgamba\b|mejillon|\bcalamar\b|\bpulpo\b|almeja|\bostra\b|vieira|cangrejo|\bkani\b|surimi|\bmarisco|\bsepia\b|jibia|scallop/,
    lacteos:  /\bleche\b|yogur|\bqueso\b|ricota|\bnata\b|mozzarella|parmesano|provolone|cottage|\bcasein/,
  },

  // Devuelve un array de RegExp activos según window.MYPUMP_PREFS.excluir.
  _excludeRegexes() {
    const tags = (typeof window !== 'undefined' && window.MYPUMP_PREFS && Array.isArray(window.MYPUMP_PREFS.excluir))
      ? window.MYPUMP_PREFS.excluir : [];
    return tags.map(t => this._EXCLUDE_GROUPS[t]).filter(Boolean);
  },

  // Info de diagnóstico del último findSubstitutes (para avisos en el modal):
  // {prefsFiltraron: n, macrosSospechosos: bool, categoriaFallback: bool}
  _lastInfo: null,

  // Categoría inferida SOLO por macros (ignora el nombre) — fallback F8 para
  // foods del Cerebro cuyo nombre no matchea keywords y caen en mixto/otra.
  _categoryByMacros(food) {
    const p = (food.prot || 0) * 4, c = (food.carb || 0) * 4, f = (food.fat || 0) * 9;
    const total = p + c + f;
    if (total <= 0) return null;
    if (p / total > 0.45) return 'proteina';
    if (f / total > 0.55) return 'grasa';
    if (c / total > 0.5)  return 'carbohidrato';
    return null;
  },

  findSubstitutes(originalFood) {
    const db = window.MYPUMP_FOOD_DB;
    this._lastInfo = { prefsFiltraron: 0, macrosSospechosos: false, categoriaFallback: false };
    if (!db || !db.length) return [];

    const originalCat = originalFood.category || this._inferCategory(originalFood);
    // Condimento REAL (sin calorías) no se sustituye. Un food calórico mal
    // inferido como condimento (macros corruptos/en cero) sigue de largo (F8).
    if (originalCat === 'condimento' && (originalFood.kcal || 0) < 30) return [];

    const dominantMacro = this._getDominantMacro(originalFood);
    const targetMacroGrams = (originalFood[dominantMacro] || 0);
    const originalKcal = originalFood.kcal;

    // Cantidad del original en gramos absolutos (para acotar el tamaño del sustituto).
    // Si el original viene en unidad/rebanada/etc., usamos unitGrams si está.
    const originalQtyG = (() => {
      const q = originalFood.qty || 0;
      if (originalFood.unit === 'g' || originalFood.unit === 'ml') return q;
      if (originalFood.unitGrams) return q * originalFood.unitGrams;
      return q; // fallback: asumir gramos
    })();
    // Tope absoluto: el sustituto no puede requerir más de 3× la cantidad del
    // original (con piso de 500g para no descartar foods razonables en porciones chicas).
    const maxQty = Math.max(originalQtyG * 3, 500);

    // F8 — Sanity de datos del original: densidad calórica implícita absurda =
    // macros probablemente corruptos (per-porción guardados como per-100g en
    // dietas viejas). No bloquea, pero el modal avisa.
    if (originalQtyG >= 20 && originalKcal > 0) {
      const dens = (originalKcal / originalQtyG) * 100;
      if (dens > 950 || dens < 10) this._lastInfo.macrosSospechosos = true;
    }

    // Exclusiones por preferencia del cliente (ej: sin cerdo para Egipto).
    const excludeRes = this._excludeRegexes();

    const matchCat = (food, cat) =>
      food.category === cat &&
      food.name.toLowerCase() !== originalFood.name.toLowerCase();

    // F8 — contar los que las prefs filtran (para avisar si vacían la lista).
    let excludedByPrefs = 0;
    const pasaPrefs = (food) => {
      if (!excludeRes.length) return true;
      const ok = !excludeRes.some(re => re.test(this._norm(food.name)));
      if (!ok) excludedByPrefs++;
      return ok;
    };

    // F8 — fallback de categoría: si la categoría exacta rinde poco (<3 no
    // universales), sumar candidatos de la categoría inferida por macros.
    let pool = db.filter(f => matchCat(f, originalCat) && pasaPrefs(f));
    const catMacros = this._categoryByMacros(originalFood);
    if (catMacros && catMacros !== originalCat) {
      const nReal = pool.filter(f => !this._isUniversal(f.name) && !f._isCustom).length;
      if (nReal < 3) {
        this._lastInfo.categoriaFallback = true;
        const extra = db.filter(f => matchCat(f, catMacros) && pasaPrefs(f));
        const seen = new Set(pool.map(f => f.name.toLowerCase()));
        for (const f of extra) if (!seen.has(f.name.toLowerCase())) pool.push(f);
      }
    }
    this._lastInfo.prefsFiltraron = excludedByPrefs;

    const ranked = pool
      .map(food => {
        const K = food.kcal || 0;                  // kcal por 100 g del sustituto
        const M = (food[dominantMacro] || 0);      // macro dominante por 100 g
        if (M === 0) return null;

        // ── Porción por MEJOR AJUSTE combinado (kcal + macro dominante) ──
        // Elegimos el factor f (porción/100g) que minimiza el desvío relativo de
        // AMBOS a la vez: min  ((K·f−K0)/K0)² + ((M·f−M0)/M0)²  (pesos iguales).
        // Solución cerrada con a=K/K0, b=M/M0:  f* = (a+b)/(a²+b²).
        // Para alimentos de perfil parecido, kcal Y macro caen las dos <5%.
        const K0 = originalKcal, M0 = targetMacroGrams;
        let factor;
        if (K0 > 0 && M0 > 0) {
          const a = K / K0, b = M / M0;
          const denom = a * a + b * b;
          factor = denom > 0 ? (a + b) / denom : (M0 / M);
        } else if (K0 > 0 && K > 0) {
          // F8 — original con macros en cero (datos corruptos) pero kcal válida:
          // igualar por kcal en vez de dar lista vacía.
          factor = K0 / K;
        } else {
          factor = M0 / M; // fallback: igualar el macro dominante
        }
        const requiredQty = factor * 100;
        // Filtro de cantidad absurda (ej: 2 kg de alcaparras como sustituto de papa)
        if (requiredQty <= 0 || requiredQty > maxQty) return null;

        let qty = Math.round(requiredQty);
        let unit = 'g';
        // Gramos que el cliente REALMENTE va a comer. Si la cantidad se
        // redondea (a gramos enteros, o peor, a unidades enteras), los macros
        // tienen que salir de ESE número y no del cálculo exacto de antes.
        let gramosReales = qty;
        // Convert to unit-based quantity if applicable
        if (food.unitGrams) {
          const units = requiredQty / food.unitGrams;
          if (units >= 0.5) {
            qty = Math.round(units);
            unit = food.unit || 'unidad';
            gramosReales = qty * food.unitGrams;
          }
        }

        // El factor se RECALCULA sobre los gramos redondeados.
        //
        // Antes los macros salían del factor exacto mientras la cantidad ya
        // estaba redondeada, y con unidades el desfase es grande: para una
        // manzana de 80 g / 42 kcal la app ofrecía "Pomelo · 1 unidad ·
        // 43 kcal" cuando un pomelo entero son 200 g = 84 kcal. El cliente se
        // come la fruta entera y registra la mitad. El sesgo queda persistido
        // en mypump_food_swaps y se repite todos los días en calcularConsumido.
        // El peor caso es 0.5 unidades —el umbral exacto de arriba— donde se
        // muestra una unidad entera y se contabiliza media.
        const factorReal = gramosReales / 100;

        const result = {
          name: food.name,
          qty,
          unit,
          kcal: Math.round(K * factorReal),
          prot: Math.round((food.prot || 0) * factorReal * 10) / 10,
          carb: Math.round((food.carb || 0) * factorReal * 10) / 10,
          fat:  Math.round((food.fat  || 0) * factorReal * 10) / 10,
          category: food.category,
        };

        // Desvío combinado (peor caso entre kcal y macro dominante) — para
        // rankear del más exacto al menos exacto y agrupar equivalentes.
        const kcalDev  = K0 > 0 ? Math.abs(result.kcal - K0) / K0 : 0;
        const macroDev = M0 > 0 ? Math.abs((result[dominantMacro] || 0) - M0) / M0 : 0;
        result._dev = Math.max(kcalDev, macroDev);

        if (food._isCustom) result._isCustom = true;
        const isUni = this._isUniversal(food.name);
        if (isUni) { result._universal = true; result._en = this._enLabel(food.name); }

        // Custom y universales: siempre disponibles (staples garantizados), con su
        // porción balanceada y su desvío real (la UI los muestra con el delta honesto).
        if (food._isCustom || isUni) return result;

        // Descartar SOLO matches genuinamente malos (perfil de macros muy distinto).
        if (result._dev > 0.35) return null;

        return result;
      })
      .filter(Boolean)
      // Más exacto primero (menor desvío combinado kcal+macro).
      .sort((a, b) => a._dev - b._dev);

    // Universales Y CUSTOM se garantizan SIEMPRE; el resto se corta a 30.
    // Sin esto, el .slice(0,30) ordenado por cercanía de kcal podría descartar
    // un staple universal con delta de kcal grande (ej. huevo entero vs pollo).
    //
    // Los custom estaban exentos del filtro de calidad (línea 282) pero NO de
    // este corte, y ahí se caían: el cliente cargaba su barrita, tocaba "Crear
    // y usar", y el flujo hacía `subs.find(...)` → undefined → cerraba el modal
    // SIN aplicar nada y sin avisar. Volvía a la misma lista, sin su alimento,
    // y buscarlo por nombre tampoco lo encontraba (la búsqueda filtra esta
    // lista YA cortada). Reintentar daba exactamente lo mismo, porque el
    // ranking es determinista.
    //
    // Pega justo cuando el perfil del alimento es lejano al original —una
    // barrita o un snack envasado— que es el caso para el que existe la
    // función. Son pocos por cliente, así que garantizarlos no infla la lista.
    const garantizado = (r) => r._universal || r._isCustom;
    const universals = ranked.filter(garantizado);
    const others     = ranked.filter(r => !garantizado(r)).slice(0, 30);
    const seen = new Set();
    return [...universals, ...others].filter(r => {
      const k = r.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },

  // Búsqueda libre por nombre dentro de los sustitutos válidos.
  // Mantiene todos los constraints de findSubstitutes (misma categoría,
  // mismo macro dominante, kcal ±10%, no reduce proteína).
  searchSubstitutes(originalFood, query) {
    const all = this.findSubstitutes(originalFood);
    if (!query) return all;
    const q = query.toLowerCase().trim();
    return all.filter(f => f.name.toLowerCase().includes(q));
  },

  // Idéntica a inferFoodCategory en cliente.html / inferCategory en food-db.js.
  // Keyword-first → reglas explícitas para no confundir asado/milanesa/hongos/etc.
  // Fallback heurístico solo cuando ningún keyword matchea.
  _inferCategory(food) {
    const name = (food.name || '').toLowerCase();
    if (/\b(carne|asado|bife|lomo|paleta|matambre|vacío|vacio|costill|nalga|cuadril|cuadrada|entraña|entrana|hígado|higado|cerdo|lechón|lechon|bondiola|jam[óo]n|salame|chorizo|longaniza|morcilla|salchicha|panceta|tocino|pollo|pavo|pato|pechuga|muslo|alita|pescado|salm[óo]n|merluza|atún|atun|sardin|trucha|lenguado|langostino|camar[óo]n|camaron|mejill[óo]n|mejillon|calamar|pulpo|kani|surimi|huevo|clara de huevo|tofu|tempeh|seit[áa]n|seitan|prote[íi]na (whey|de soja|vegetal)|pavita|cordero|cabrito|conejo|vísc|visc|chinchulín|riñón|rinon|mondongo|carpaccio|carne picada|hamburguesa)/.test(name)
        && !/leche|yogur|queso/.test(name)) return 'proteina';
    if (/\b(leche(?! de coco)|yogur|yoghurt|kéfir|kefir|requesón|cottage|cuajada|nata|burrata|mozzarella|mozarella|provolone|provoleta|parmesano|reggianito|queso|cheddar|gouda|gruyere|brie|camembert|gorgonzola|fontina|sardo|tybo|port salut|ricotta|crema de leche|caf[ée] con leche|leche de soja|cacao con leche|chocolatada)\b/.test(name))
      return 'lacteo';
    if (/\b(aceite|manteca|mantequilla|margarina|mayonesa|crema (?!de leche)|nuez|nueces|almendra|cacahuet|cacahuete|man[íi] |\bmaní$|pistacho|avellana|castaña|piñ[óo]n|semilla|ch[íi]a|lin(o|aza)|s[ée]samo|sesamo|chía|coco rallado|leche de coco|aceitun|olivas|palta|aguacate|tahini|mantequilla de maní|mantequilla de almendras|ghee|sebo)\b/.test(name))
      return 'grasa';
    if (!/polenta|harina|copos? de ma[íi]z|corn flakes|trigo (sarraceno|burgol)|helado|tarta|torta|kuchen|pie|mermelada|jugo|néctar|nectar|licuado|smoothie|jarabe|sirope/.test(name) && (
        /\b(manzana|banan|pl[áa]tano|naranja|mandarin|kiwi|fres|frutilla|uva|pera|durazno|melocot[óo]n|ciruela|mel[óo]n|melon|sand[íi]a|pomelo|mango|anan[áa]|piña|pina|ar[áa]ndano|arandano|cereza|lim[óo]n|limon|papaya|mam[óo]n|maracuy[áa]|higo|frambuesa|mora|d[áa]til|datil|grosella|granada|guayaba|caqui|chirimoya|tuna|n[íi]spero|nispero|carambola|pitaya|lychee|rambut[áa]n|fruta de la pasi[óo]n|coco fresco)\w*/.test(name) ||
        /\b(zanahoria|calabaza|zapallit|zucchini|tomate|pepino|lechug|r[úu]cula|rucula|apio|repollo|berenjena|morr[óo]n|morron|pimiento|cebolla|chauch|arveja|guisante|remolach|champiñ[óo]n|champinon|hongo|esp[áa]rrago|esparrago|alcauci|alcachof|palmito|ma[íi]z|choclo|puerro|acelga|radicheta|endivia|escarola|espinac|br[óo]coli|brocoli|coliflor|kale|repollito|rabanit|r[áa]bano|nabo|hinojo|jalapeñ|jalapeno|chile(?! con carne)|aj[íi] (picante|verde|rojo|amarillo)|pimentón fresco|jengibre fresco|cúrcuma fresca|verduras? salteadas|wok de verduras|ensalada (?!cesar|c[ée]sar))\w*/.test(name) ||
        /^ajo$|^ajos$|^cabeza de ajo/.test(name)
      )) return 'fruta_verdura';
    if (/\b(papa(?! frita)|patata(?! frita)|batata|camote|boniato|yuca|mandioca|cassava|tap[íi]oca|tapioca|polenta|plátano macho|platano macho)\b/.test(name))
      return 'carbohidrato';
    if (/\b(lenteja|garbanzo|frijol|poroto|jud[íi]a blanca|judia blanca|alubia|haba|soja cocida|soya|edamame|chícharo|chicharo)\b/.test(name))
      return 'carbohidrato';
    if (/\b(arroz|pasta|fideo|spaguett|spaghet|tallarines|ravioli|ñoqui|gnocch|pan(?! con|cake)|pancake|hotcake|tostada|harina|avena|cuscus|cousc[óo]us|quinoa|cebada|bulgur|trigo (sarraceno)?|cereal|granola|galleta|tortilla(?! española)|bollillo|telera|pita|wrap|arepa|crouton|chocolate|miel|az[úu]car|edulcorante|mermelada|dulce de leche|alfajor|barrita|snack|cracker|chip|salsa de tomate|kétchup|ketchup|panqueque|waffle|donut|crep|brownie|muffin|budín|budin|bizcoch|torta|magdalena|barra cereal|gomitas|caramelo|chuche)\b/.test(name))
      return 'carbohidrato';
    if (/\b(mostaza|vinagre|sal\b|pimienta|albahaca|comino|perejil|orégano|oregano|romero|tomillo|laurel|nuez moscada|p[áa]prika|cilantro|hierba|condimento|caldo cubo|sazonador|chimichurri|salsa picante|tabasco|sriracha)\b/.test(name))
      return 'condimento';
    // Fallback heurístico
    const total = (food.prot||0) + (food.carb||0) + (food.fat||0);
    if (total === 0) return 'condimento';
    const pPct = food.prot / total, cPct = food.carb / total, fPct = food.fat / total;
    if (pPct > 0.5) return 'proteina';
    if (cPct > 0.5) return 'carbohidrato';
    if (fPct > 0.5) return 'grasa';
    if (food.prot > 0 && food.carb > 0 && fPct < 0.3) return 'lacteo';
    if (cPct > 0.4) return 'fruta_verdura';
    return 'mixto';
  },

  _getDominantMacro(food) {
    const kcalFromProt = (food.prot||0) * 4;
    const kcalFromCarb = (food.carb||0) * 4;
    const kcalFromFat  = (food.fat||0)  * 9;
    if (kcalFromProt >= kcalFromCarb && kcalFromProt >= kcalFromFat) return 'prot';
    if (kcalFromCarb >= kcalFromFat) return 'carb';
    return 'fat';
  },
};

/* ---- EXERCISE SWAP ----
 * Espejo de foodSwap, pero para EJERCICIOS. Lee el catálogo en memoria
 * (window.MYPUMP_EJERCICIO_DB, cargado en el bootstrap de cliente.html).
 *
 * REGLA CRÍTICA (no negociable): un sustituto SOLO es válido si tiene el
 * MISMO patron_movimiento (gesto exacto) Y el MISMO primary_muscle que el
 * original. NO se sustituye por otro patrón aunque comparta músculo
 * (press inclinado ≠ press plano ≠ aperturas ≠ press militar).
 *
 * Caso de uso: "la máquina está ocupada, dame la MISMA variante con otro
 * equipo" → por eso ordenamos priorizando equipo DISTINTO al del original.
 *
 * Fail-safe: si el ejercicio no resuelve en el catálogo, o su
 * patron_movimiento es NULL, devolvemos [] (no ofrecemos sustitutos).
 */
window.MyPump.exerciseSwap = {

  // 01/12 (Mati, como SustitucionEjercicios.fueraDelBuscador de las apps 2.3.4): ejercicios tras nuca que ya no se
  // ofrecen al sustituir. Siguen en el catálogo, así que se resuelven como siempre: el plan que trae uno lo muestra y
  // quien ya eligió uno lo sigue viendo (el swap guarda su nombre y sus fotos), con su «Volver a…». Solo dejan de poder
  // elegirse. «Press» de Chain_Press y de Seated_Triceps_Press NO va acá. Una sola lista: findSubstitutes la aplica y de
  // ahí salen el botón, el buscador y searchSubstitutes.
  FUERA_DEL_BUSCADOR: new Set([
    'Neck_Press', 'Push_Press_-_Behind_the_Neck', 'Standing_Barbell_Press_Behind_Neck', 'Wide-Grip_Pulldown_Behind_The_Neck',
  ]),

  // Etiquetas legibles de equipamiento (free-exercise-db → español).
  EQUIP_LABEL: {
    'machine':       'Máquina',
    'dumbbell':      'Mancuernas',
    'barbell':       'Barra',
    'cable':         'Polea',
    'body only':     'Peso corporal',
    'kettlebells':   'Kettlebell',
    'bands':         'Banda',
    'e-z curl bar':  'Barra Z',
    'exercise ball': 'Pelota',
    'medicine ball': 'Balón medicinal',
    'other':         'Otro',
  },

  // Misma normalización que el RPC mypump_match_ejercicio_por_nombre:
  // minúsculas, sin tildes, sin paréntesis, sin sufijos -d1-0, espacios colapsados.
  _norm(s) {
    let n = (s || '').toLowerCase();
    n = n.replace(/[áàäâã]/g,'a').replace(/[éèëê]/g,'e').replace(/[íìïî]/g,'i')
         .replace(/[óòöôõ]/g,'o').replace(/[úùüû]/g,'u').replace(/ñ/g,'n');
    n = n.replace(/\(.*?\)/g,' ');        // paréntesis fuera
    n = n.replace(/-d\d+-\d+/g,' ');       // sufijos de id del ejercicio publicado
    n = n.replace(/[^a-z0-9 ]+/g,' ');     // solo alfanumérico
    n = n.replace(/\s+/g,' ').trim();
    return n;
  },

  // Etiqueta de equipo legible. "Smith" en el name_en → Multipower
  // (free-exercise-db etiqueta los Smith como equipment 'machine'/'barbell').
  _equipLabel(entry) {
    if (/\bsmith\b/i.test(entry.name_en || '')) return 'Multipower';
    return this.EQUIP_LABEL[entry.equipment] || (entry.equipment ? entry.equipment : 'Otro');
  },

  // ── Matcher por REGLAS español → slug (gesto exacto) ──────────────
  // Las rutinas publicadas guardan el nombre en español, sin slug y a veces sin
  // imágenes. El RPC trigram contra el catálogo en inglés es PELIGROSO (matchea
  // "pullover" con "crunch"), así que resolvemos con reglas determinísticas —
  // el mismo set que usamos para asignar imágenes (semánticamente correcto).
  // Orden = prioridad (la primera que matchea gana). Específico → general.
  _RESOLVE_RULES: [
    [/cinta.*trote|trote suave|cinta.*suave/, 'Jogging_Treadmill'],
    [/cinta|caminadora|treadmill/, 'Running_Treadmill'],
    [/rollout|ab wheel|rueda abdom/, 'Ab_Roller'],
    [/crunch.*maquina|crunch en m/, 'Ab_Crunch_Machine'],
    [/plancha|plank/, 'Plank'],
    [/remo.*maquina palanca|palanca|leverage.*row|iso.?row/, 'Leverage_Iso_Row'],
    [/remo.*polea.*sentad|seated cable row|remo en polea sentad/, 'Seated_Cable_Rows'],
    [/remo.*menton|upright row/, 'Upright_Cable_Row'],
    [/remo.*polea|cable row/, 'Seated_Cable_Rows'],
    [/remo.*mancuern/, 'Bent_Over_Two-Dumbbell_Row'],
    [/remo.*barra|remo con barra/, 'Bent_Over_Barbell_Row'],
    [/jalon.*neutr|jalon.*v.?bar|agarre neutro/, 'V-Bar_Pulldown'],
    [/jalon.*pecho|jalon.*prono|pulldown|jalon/, 'Wide-Grip_Lat_Pulldown'],
    [/pajaro|reverse.*fly|reverse pec deck|deltoides posterior/, 'Reverse_Machine_Flyes'],
    [/face pull/, 'Face_Pull'],
    [/elevac.*later.*polea|elevac.*later.*cable|elevac.*later.*una mano/, 'Cable_Seated_Lateral_Raise'],
    [/elevac.*later/, 'Side_Lateral_Raise'],
    [/extension.*overhead.*cuerda|overhead.*cuerda|rope.*overhead/, 'Cable_Rope_Overhead_Triceps_Extension'],
    [/extension.*overhead.*mancuern|overhead.*mancuern/, 'Seated_Triceps_Press'],
    [/extension.*polea alta|extension.*tricep.*polea|polea alta.*tricep|extension.*barra.*tricep|extension de tricep/, 'Triceps_Pushdown'],
    [/push.?down/, 'Triceps_Pushdown'],
    [/patada.*tricep|tricep.*kickback/, 'Tricep_Dumbbell_Kickback'],
    [/press cerrad.*smith|press cerrad.*multipower/, 'Smith_Machine_Close-Grip_Bench_Press'],
    [/press cerrad|close.?grip.*bench/, 'Close-Grip_Barbell_Bench_Press'],
    [/press.*inclin.*maquin/, 'Leverage_Incline_Chest_Press'],
    [/press.*inclin.*mancuern/, 'Incline_Dumbbell_Press'],
    [/press.*inclin.*smith|press.*inclin.*multipower/, 'Smith_Machine_Incline_Bench_Press'],
    [/press.*inclin/, 'Barbell_Incline_Bench_Press_-_Medium_Grip'],
    [/press.*plano.*maquin/, 'Leverage_Chest_Press'],
    [/press.*plano.*mancuern/, 'Dumbbell_Bench_Press'],
    [/press.*plano.*smith|press.*plano.*multipower/, 'Smith_Machine_Bench_Press'],
    [/press.*plano|press banca/, 'Barbell_Bench_Press_-_Medium_Grip'],
    [/press.*militar.*maquin|press hombros?.*maquin|press.*hombro.*maquin/, 'Machine_Shoulder_Military_Press'],
    [/press.*mancuern.*sentad|press hombros?.*mancuern|press.*hombro.*mancuern/, 'Seated_Dumbbell_Press'],
    [/press.*hombro|press.*militar/, 'Seated_Dumbbell_Press'],
    [/apertur.*inclin/, 'Incline_Dumbbell_Flyes'],
    [/cruce.*polea.*bajo|low cable cross/, 'Low_Cable_Crossover'],
    [/apertur.*polea|cruce.*polea|crossover/, 'Cable_Crossover'],
    [/apertur|pec deck|butterfly/, 'Butterfly'],
    [/fondos|dips/, 'Dips_-_Chest_Version'],
    [/curl.*predicad.*maquin|preacher.*machine/, 'Machine_Preacher_Curls'],
    [/curl.*predicad/, 'Preacher_Curl'],
    [/curl.*martillo|hammer/, 'Hammer_Curls'],
    [/curl.*spider|spider/, 'Spider_Curl'],
    [/curl.*inclin/, 'Incline_Dumbbell_Curl'],
    [/curl.*invers|reverse.*curl|curl inverso/, 'Reverse_Cable_Curl'],
    [/curl.*polea.*una mano|curl.*cable.*una mano|curl en cable a una mano/, 'Standing_One-Arm_Cable_Curl'],
    [/curl.*polea|curl.*cable/, 'Standing_Biceps_Cable_Curl'],
    [/curl.*mancuern.*sentad/, 'Seated_Dumbbell_Curl'],
    [/curl.*mancuern/, 'Dumbbell_Bicep_Curl'],
    [/curl.*barra/, 'Barbell_Curl'],
    [/curl femoral.*sentad|leg curl.*sentad|femoral sentad/, 'Seated_Leg_Curl'],
    [/curl femoral|leg curl|hamstring curl|femoral/, 'Lying_Leg_Curls'],
    [/extension.*cuad|leg extension|cuadricep/, 'Leg_Extensions'],
    [/prensa|leg press/, 'Leg_Press'],
    [/hack squat|sentadilla hack|sentadilla jaca/, 'Hack_Squat'],
    [/sentadilla.*bulgar|split squat|bulgara/, 'Split_Squat_with_Dumbbells'],
    [/sentadilla.*smith|smith.*squat|sentadilla.*multipower/, 'Smith_Machine_Squat'],
    [/sentadilla|squat/, 'Barbell_Squat'],
    [/zancada|lunge|estocada/, 'Dumbbell_Lunges'],
    [/peso muerto.*rumano|romanian|rdl.*mancuern/, 'Stiff-Legged_Dumbbell_Deadlift'],
    [/\brdl\b|peso muerto.*rigid|stiff.?leg/, 'Romanian_Deadlift'],
    [/peso muerto|deadlift/, 'Barbell_Deadlift'],
    [/hip thrust|empuje de cadera/, 'Barbell_Hip_Thrust'],
    [/puente.*gluteo|glute bridge/, 'Barbell_Glute_Bridge'],
    [/patada.*gluteo|patada.*tras|kickback.*glute/, 'One-Legged_Cable_Kickback'],
    [/abductor|abduccion/, 'Thigh_Abductor'],
    [/aductor|aduccion/, 'Thigh_Adductor'],
    [/soleo|talon sentad|seated calf/, 'Seated_Calf_Raise'],
    [/talon.*multipower|talon.*smith|smith.*calf/, 'Smith_Machine_Calf_Raise'],
    [/talon|gemelo|\bcalf\b|gastrocnem|pantorrilla/, 'Standing_Calf_Raises'],
    [/encogim|shrug|trapecio/, 'Dumbbell_Shrug'],
    [/elevac.*frontal|front raise/, 'Front_Cable_Raise'],
    [/pullover.*mancuern/, 'Straight-Arm_Dumbbell_Pullover'],
    [/pullover/, 'Straight-Arm_Pulldown'],
    [/skull|press frances|french|rompecraneo/, 'EZ-Bar_Skullcrusher'],
    [/dominad|pull.?up|pullup/, 'Pullups'],
    [/flexion|push.?up|lagartij/, 'Pushups'],
  ],

  _resolveByRules(nombre) {
    const n = this._norm(nombre);
    if (!n) return null;
    for (const [re, slug] of this._RESOLVE_RULES) {
      if (re.test(n)) return slug;
    }
    return null;
  },

  // Resuelve el ejercicio original (de la rutina) a una entrada del catálogo.
  // Prioridad: slug explícito → slug embebido en la URL de imagen →
  // matcher por reglas (ES→slug) → alias/nombre exacto. SIN trigram (peligroso).
  _resolve(originalEjercicio) {
    const db = window.MYPUMP_EJERCICIO_DB;
    if (!db || !db.length) return null;

    const byId = {};
    for (const e of db) byId[e.slug_en] = e;

    // 1) slug explícito (catalogo_slug / _matched_slug)
    let slug = originalEjercicio.catalogo_slug
            || originalEjercicio.images?._matched_slug
            || originalEjercicio._matched_slug
            || null;
    if (slug && byId[slug]) return byId[slug];

    // 2) slug embebido en la URL de imagen: .../exercise-images/<SLUG>/<0|1>.jpg
    const imgUrl = originalEjercicio.images?.eccentric || originalEjercicio.images?.concentric || '';
    const m = /exercise-images\/([^/]+)\//.exec(imgUrl);
    if (m && byId[m[1]]) return byId[m[1]];

    // 3) matcher por reglas español → slug (gesto exacto)
    slug = this._resolveByRules(originalEjercicio.nombre || originalEjercicio.name || '');
    if (slug && byId[slug]) return byId[slug];

    // 4) alias / nombre normalizado exacto (sin contains laxo: evita falsos cruces)
    const nn = this._norm(originalEjercicio.nombre || originalEjercicio.name || '');
    if (!nn) return null;
    let hit = db.find(e => e.name_normalized === nn);
    if (hit) return hit;
    hit = db.find(e => Array.isArray(e.aliases_es) && e.aliases_es.includes(nn));
    return hit || null;
  },

  // ── Traductor compositivo name_en → español ───────────────────────
  // El catálogo (free-exercise-db) está en inglés. Para mostrar los sustitutos
  // en español componemos: BASE (gesto) + MODIFICADORES (inclinado/sentado…) +
  // EQUIPO (con barra / en polea…). Orden de listas = específico → general.
  _BASE_ES: [
    [/romanian deadlift/, 'Peso muerto rumano'],
    [/stiff.?leg.*deadlift|stiff legged/, 'Peso muerto piernas rígidas'],
    [/sumo deadlift/, 'Peso muerto sumo'],
    [/trap bar deadlift/, 'Peso muerto con trap bar'],
    [/deadlift/, 'Peso muerto'],
    [/good morning/, 'Buenos días'],
    [/leg press/, 'Prensa de piernas'],
    [/hack squat/, 'Hack squat'],
    [/split squat|bulgarian/, 'Sentadilla búlgara'],
    [/front squat/, 'Sentadilla frontal'],
    [/squat/, 'Sentadilla'],
    [/walking lunge/, 'Zancadas caminando'],
    [/lunge|lunges/, 'Zancadas'],
    [/step-?up/, 'Subida al cajón'],
    [/leg extension/, 'Extensión de cuádriceps'],
    [/lying leg curl/, 'Curl femoral acostado'],
    [/seated leg curl/, 'Curl femoral sentado'],
    [/leg curl|glute ham|nordic/, 'Curl femoral'],
    [/hip thrust/, 'Hip thrust'],
    [/glute bridge/, 'Puente de glúteos'],
    [/(glute|cable) kickback|kickback/, 'Patada de glúteo'],
    [/thigh abductor|hip abduction|abductor/, 'Abductores'],
    [/thigh adductor|hip adduction|adductor/, 'Aductores'],
    [/seated calf raise|calf raise.*seated/, 'Elevación de talones sentado'],
    [/calf raise|calf press|calves/, 'Elevación de talones'],
    [/bench press/, 'Press de banca'],
    [/chest press/, 'Press de pecho'],
    [/shoulder press|military press/, 'Press militar'],
    [/overhead press|push press/, 'Press sobre la cabeza'],
    [/arnold press/, 'Press Arnold'],
    [/floor press/, 'Press en el piso'],
    [/\bpress\b/, 'Press'],
    [/lat pulldown|pulldown|pull-down|pull down/, 'Jalón al pecho'],
    [/chin-?up/, 'Dominadas supinas'],
    [/pull-?up|pullup/, 'Dominadas'],
    [/straight-?arm|pullover/, 'Pullover'],
    [/upright row/, 'Remo al mentón'],
    [/t-bar row/, 'Remo en T'],
    [/\brows?\b/, 'Remo'],
    [/face pull/, 'Face pull'],
    [/rear delt|reverse fly|reverse machine fly|rear lateral/, 'Pájaros'],
    [/lateral raise|side lateral/, 'Elevaciones laterales'],
    [/front raise/, 'Elevaciones frontales'],
    [/shrug/, 'Encogimientos'],
    [/pec deck|butterfly/, 'Pec deck'],
    [/crossover|cross over|cable cross/, 'Cruce de poleas'],
    [/fly|flye/, 'Aperturas'],
    [/hammer curl/, 'Curl martillo'],
    [/preacher curl/, 'Curl predicador'],
    [/spider curl/, 'Curl araña'],
    [/concentration curl/, 'Curl concentrado'],
    [/reverse curl/, 'Curl invertido'],
    [/wrist curl/, 'Curl de muñeca'],
    [/bicep.*curl|curl/, 'Curl de bíceps'],
    [/pushdown|push-down|push down/, 'Extensión de tríceps en polea'],
    [/skull|french press|nose breaker/, 'Press francés'],
    [/overhead.*(triceps|extension)|triceps.*overhead/, 'Extensión de tríceps sobre la cabeza'],
    [/triceps? (extension|press)|extension.*triceps/, 'Extensión de tríceps'],
    [/dips?\b/, 'Fondos'],
    [/push-?up|pushup/, 'Flexiones'],
    [/rollout|roller|ab wheel/, 'Rollout'],
    [/plank/, 'Plancha'],
    [/hanging.*raise|leg raise|knee raise/, 'Elevación de piernas'],
    [/russian twist|oblique|woodchop|wood chop/, 'Oblicuos'],
    [/crunch|sit-?up/, 'Crunch'],
    [/hyperextension|back extension/, 'Hiperextensiones'],
  ],
  _EQUIP_ES: [
    [/\bsmith\b/, 'en multipower'],
    [/leverage|lever |machine/, 'en máquina'],
    [/cable|pulley/, 'en polea'],
    [/e-?z[ -]?(curl )?bar/, 'con barra Z'],
    [/dumbbell|\bdb\b/, 'con mancuernas'],
    [/barbell/, 'con barra'],
    [/kettlebell/, 'con kettlebell'],
    [/\bband\b|bands/, 'con banda'],
    [/exercise ball|ball /, 'con pelota'],
  ],
  _MOD_ES: [
    [/incline/, 'inclinado'],
    [/decline/, 'declinado'],
    [/close-?grip/, 'agarre cerrado'],
    [/wide-?grip/, 'agarre ancho'],
    [/one-?arm|single-?arm|one arm/, 'a una mano'],
  ],

  // Traduce el nombre de un ejercicio del catálogo a español compositivo.
  // Devuelve el name_en si no encuentra base (mejor inglés que algo roto).
  _toEs(entry) {
    const en = (entry.name_en || '').toLowerCase();
    if (!en) return entry.slug_en ? entry.slug_en.replace(/_/g, ' ') : '';
    let base = null;
    for (const [re, es] of this._BASE_ES) { if (re.test(en)) { base = es; break; } }
    if (!base) return entry.name_en;          // fallback: inglés
    let eq = '';
    for (const [re, es] of this._EQUIP_ES) { if (re.test(en)) { eq = es; break; } }
    const mods = [];
    for (const [re, es] of this._MOD_ES) { if (re.test(en)) mods.push(es); }
    let out = base;
    if (mods.length) out += ' ' + mods.join(' ');
    // Evitar redundancia: no agregar el equipo si la base ya lo implica
    // ('Cruce de poleas' ya tiene polea, 'Prensa de piernas' no lleva equipo, etc.)
    const eqCore = { 'en polea':'polea','en máquina':'máquina','en multipower':'multipower','con barra':'barra','con mancuernas':'mancuern','con kettlebell':'kettlebell','con banda':'banda','con barra Z':'barra z','con pelota':'pelota' };
    if (eq && !out.toLowerCase().includes(eqCore[eq] || eq.toLowerCase())) out += ' ' + eq;
    return out;
  },

  // Devuelve los sustitutos válidos del ejercicio original.
  findSubstitutes(originalEjercicio) {
    const db = window.MYPUMP_EJERCICIO_DB;
    if (!db || !db.length) return [];

    const entry = this._resolve(originalEjercicio);
    if (!entry) return [];

    const patron = entry.patron_movimiento;
    if (!patron) return [];                 // fail-safe: sin patrón → no sugerir

    const muscle    = entry.primary_muscle;
    const origEquip = entry.equipment;

    return db
      .filter(e =>
        e.patron_movimiento === patron &&    // MISMO gesto exacto (hard filter)
        e.primary_muscle === muscle &&       // MISMO músculo
        e.slug_en !== entry.slug_en &&       // excluir el original
        !this.FUERA_DEL_BUSCADOR.has(e.slug_en)   // tras nuca: no se ofrece (antes del dedup, como las apps)
      )
      .map(e => ({
        slug:          e.slug_en,
        // Nombre traducido al español (compositivo). aliases_es del catálogo son
        // keywords genéricas ('remo','jalon'), no sirven para distinguir variantes.
        name:          this._toEs(e),
        name_en:       e.name_en,
        equipo:        this._equipLabel(e),
        equipmentRaw:  e.equipment,
        primary_muscle:e.primary_muscle,
        patron_movimiento: e.patron_movimiento,
        images: {
          eccentric:  e.image_eccentric  || null,
          concentric: e.image_concentric || null,
        },
        _sameEquip: e.equipment === origEquip,
      }))
      // Priorizar equipo DISTINTO (máquina ocupada → dame la otra variante),
      // luego alfabético por nombre.
      .sort((a, b) => {
        if (a._sameEquip !== b._sameEquip) return a._sameEquip ? 1 : -1;
        return a.name.localeCompare(b.name, 'es');
      })
      // Dedup por nombre+equipo: varias variantes casi idénticas traducen al
      // mismo nombre ('Dominadas [Peso corporal]' ×3). Conservamos la primera.
      .filter((s, i, arr) => arr.findIndex(x => x.name === s.name && x.equipo === s.equipo) === i)
      .slice(0, 30);
  },

  // 2.3.1, port de sustitutosDeCardio de las apps: las máquinas de cardio se ofrecen entre sí, con su nombre en castellano
  // (el catálogo no las traduce y las trae sin patrón). El orden es el de la lista; sin la del plan.
  CARDIO: [
    ['Walking_Treadmill', 'Cinta (caminata)'], ['Jogging_Treadmill', 'Cinta (trote)'],
    ['Bicycling_Stationary', 'Bicicleta fija'], ['Recumbent_Bike', 'Bicicleta reclinada'],
    ['Elliptical_Trainer', 'Elíptico'], ['Rowing_Stationary', 'Remo ergómetro'], ['Stairmaster', 'Escaladora'],
  ],
  cardioSubstitutes(originalEjercicio) {
    const db = window.MYPUMP_EJERCICIO_DB;
    if (!db || !db.length) return [];
    const propio = this._resolve(originalEjercicio);
    const out = [];
    for (const [slug, nombre] of this.CARDIO) {
      const e = db.find(x => x.slug_en === slug);
      if (!e || (propio && propio.slug_en === e.slug_en)) continue;
      out.push({
        slug: e.slug_en, name: nombre, name_en: e.name_en, equipo: this._equipLabel(e), equipmentRaw: e.equipment,
        primary_muscle: e.primary_muscle, patron_movimiento: e.patron_movimiento,
        images: { eccentric: e.image_eccentric || null, concentric: e.image_concentric || null }, _sameEquip: true,
      });
    }
    return out;
  },

  // Búsqueda libre por nombre dentro de los sustitutos válidos
  // (mantiene todos los constraints de findSubstitutes).
  searchSubstitutes(originalEjercicio, query) {
    const all = this.findSubstitutes(originalEjercicio);
    if (!query) return all;
    const q = query.toLowerCase().trim();
    return all.filter(s => s.name.toLowerCase().includes(q) || (s.name_en||'').toLowerCase().includes(q));
  },
};

/* ---- UI HELPERS ---- */
window.MyPump.ui = {

  /**
   * Muestra un modal de confirmación genérico.
   * @param {object} opts
   * @param {string} opts.title        — Título del modal
   * @param {string} [opts.body]       — Texto descriptivo (opcional)
   * @param {string} [opts.confirmLabel] — Label del botón de confirmar (default: "Confirmar")
   * @param {string} [opts.cancelLabel]  — Label del botón de cancelar (default: "Cancelar")
   * @returns {Promise<boolean>}        — true si confirmó, false si canceló/cerró
   */
  showConfirmModal({ title, body = '', confirmLabel = 'Confirmar', cancelLabel = 'Cancelar' }) {
    return new Promise(resolve => {
      const host = document.getElementById('modalHost');
      if (!host) { resolve(false); return; }

      host.innerHTML = `
        <div class="modal-back" id="confirmBack">
          <div class="modal-sheet" style="max-width:380px">
            <div class="modal-handle"></div>
            <div class="modal-title">${title}</div>
            ${body ? `<div class="modal-text">${body}</div>` : ''}
            <button class="btn-primary" id="confirmYes">${confirmLabel}</button>
            <button class="btn-secondary" id="confirmNo">${cancelLabel}</button>
          </div>
        </div>`;

      function close(result) {
        host.innerHTML = '';
        resolve(result);
      }

      document.getElementById('confirmYes').addEventListener('click', () => close(true));
      document.getElementById('confirmNo').addEventListener('click',  () => close(false));
      document.getElementById('confirmBack').addEventListener('click', e => {
        if (e.target.id === 'confirmBack') close(false);
      });
    });
  },
};

/* 2.3.1 — Reemplazos de comida sin subir las kcal en silencio (mismas reglas y vectores que iOS y Android,
 * apps/shared/vectores/reemplazos_kcal.json). Los universales y los propios van arriba solo con hasta 15 % de desvío;
 * un reemplazo que suma más del 10 % o más de 60 kcal pide confirmación; la cabecera de Dieta dice cuánto suman. */
window.MyPump.reemplazosKcal = {
  DESVIO_ARRIBA: 0.15,
  CONFIRMAR_FRACCION: 0.10,
  CONFIRMAR_KCAL: 60,

  _n(x) { if (x === null || x === undefined || x === "") return null; const v = Number(x); return Number.isFinite(v) ? v : null; },

  // Desvío relativo del reemplazo contra el original; null sin kcal en el original («sin dato»).
  desvio(kcalOriginal, kcalReemplazo) {
    const o = this._n(kcalOriginal), r = this._n(kcalReemplazo);
    if (o === null || o <= 0 || r === null) return null;
    return (r - o) / o;
  },

  // El «+N %» de cada opción, o null para mostrar «sin dato».
  desvioPct(kcalOriginal, kcalReemplazo) {
    const d = this.desvio(kcalOriginal, kcalReemplazo);
    return d === null ? null : Math.round(d * 100);
  },

  // Arriba («Disponibles en cualquier país») solo los universales con hasta 15 %. Abajo, primero los propios con hasta
  // 15 % y después todo lo demás ordenado por desvío (sin dato al final, en el orden del motor).
  ordenar(subs, kcalOriginal) {
    const conD = subs.map((s, i) => ({ s, i, d: this.desvio(kcalOriginal, s.kcal) }));
    const cerca = x => x.d !== null && Math.abs(x.d) <= this.DESVIO_ARRIBA + 1e-9;
    const universales = conD.filter(x => x.s._universal && cerca(x));
    const propios = conD.filter(x => !x.s._universal && x.s._isCustom && cerca(x));
    const tomados = new Set([...universales, ...propios]);
    const resto = conD.filter(x => !tomados.has(x)).sort((a, b) => {
      if (a.d === null || b.d === null) return (a.d === null) - (b.d === null) || a.i - b.i;
      return Math.abs(a.d) - Math.abs(b.d) || a.i - b.i;
    });
    return { universales: universales.map(x => x.s), resto: [...propios, ...resto].map(x => x.s) };
  },

  // Cuántas kcal suma el reemplazo por día (redondeado).
  suma(kcalOriginal, kcalReemplazo) {
    const r = this._n(kcalReemplazo);
    if (r === null) return 0;
    return Math.round(r - (this._n(kcalOriginal) || 0));
  },

  pideConfirmacion(kcalOriginal, kcalReemplazo) {
    const r = this._n(kcalReemplazo);
    if (r === null) return false;
    const suma = r - (this._n(kcalOriginal) || 0);
    if (suma <= 0) return false;
    if (suma > this.CONFIRMAR_KCAL) return true;
    const d = this.desvio(kcalOriginal, kcalReemplazo);
    return d !== null && d > this.CONFIRMAR_FRACCION + 1e-9;
  },

  textoConfirmacion(kcalOriginal, kcalReemplazo) {
    return `Este cambio suma ${this.suma(kcalOriginal, kcalReemplazo)} kcal a esta comida y a todos tus días. ¿Lo usás igual?`;
  },
  USAR_IGUAL: 'Usar igual',
  ELEGIR_OTRO: 'Elegir otro',

  // El renglón de la cabecera de Dieta con la suma de los reemplazos del día; null si no mueven nada.
  renglon(suma) {
    const n = Math.round(this._n(suma) || 0);
    if (n === 0) return null;
    return n > 0 ? `Tus reemplazos suman +${n} kcal` : `Tus reemplazos restan ${-n} kcal`;
  },
  DESHACER: 'Deshacer',
};


/* 2.3.1 — «¿Cómo se lee?» de la cabecera de Dieta: los mismos textos que iOS y Android
 * (apps/shared/vectores/como_se_lee.json). VIDEO: lugar para un video opcional (sin URL https no hay botón). */
window.MyPump.comoSeLee = {
  BOTON: '¿Cómo se lee?',
  TITULO: 'Cómo se lee tu dieta',
  PASOS: [
    'Cada tarjeta es una comida del día, con lo que tenés que comer y cuántas calorías suma.',
    'Si una comida tiene opciones (A, B…), elegí una sola: cualquiera te sirve igual.',
    'Cuando comés, tocá «Comí». Arriba se va sumando lo que comiste en el día.',
    '¿No conseguís un alimento? Tocá el botón de las dos flechas y elegí otro parecido.',
  ],
  VER_VIDEO: 'Ver el video',
  CERRAR: 'Entendido',
  VIDEO: null,
  urlVideo(v) {
    const t = (v === undefined ? this.VIDEO : v);
    if (typeof t !== 'string') return null;
    const s = t.trim();
    return /^https:\/\/[^\s/"'<>]+(\/[^\s"'<>]*)?$/.test(s) ? s : null;
  },
};

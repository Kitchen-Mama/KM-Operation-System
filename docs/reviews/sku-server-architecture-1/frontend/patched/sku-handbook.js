// ========================================
// SKU Handbook Page Logic
// ========================================

const SkuHandbookState = {
    search: '',
    productLine: [],  // empty = all
    brand: [],        // empty = all
    lifecycle: [],    // empty = all
    selectedSku: null
};

const LIFECYCLE_MAP = {
    'Active': 'Running in the Market',
    'Running': 'Running in the Market',
    'Running in the Market': 'Running in the Market',
    'Running in the market': 'Running in the Market',
    'Upcoming': 'Upcoming SKU',
    'Upcoming SKU': 'Upcoming SKU',
    'Phasing Out': 'Phasing Out',
    'Closure': 'Closure',
    'Closed': 'Closure'
};

function normalizeSkuHandbookItem(item, lifecycleGroup) {
    var lc = window.getNormalizedSkuStatus ? getNormalizedSkuStatus(item) : lifecycleGroup;
    var img = window.getNormalizedSkuImage ? getNormalizedSkuImage(item) : (item.image || item.imageUrl || '');
    return {
        sku: item.sku || '',
        productName: item.productName || item.item || item.name || '',
        productLine: item.category || '',
        series: item.series || '',
        brand: 'Kitchen Mama',
        lifecycle: lc,
        image: img,
        shortDescription: '',
        dimensions: item.itemDimensions || '',
        weight: item.itemWeight || '',
        material: '',
        keyFeatures: '',
        sellingPoints: '',
        useCases: '',
        notes: '',
        msrp: item.msrp || '',
        sellingPrice: item.sellingPrice || '',
        hscode: item.hscode || '',
        pm: item.pm || ''
    };
}

// F1-7J-A3 · bounded scoped read cutover — SKU Handbook was the last legitimate app-prime-dependent primary surface
// (getSkuKnowledgeItems reads the broad cache with no self-load). Canonical mode sources its 3 knowledge tables
// (sku_details, product_features, sku_handbook_summaries) from ONE bounded getTable-based scoped read
// (KM.DB.loadScopedTables) — NO whole-DB loadOperationDb, NO app-prime dependency. Kill switch:
// window.KM_SCOPED_PAGE_READS = false → Legacy. The knowledge merge reuses the SAME buildSkuKnowledgeItems as the broad
// getter (BEFORE == AFTER). Fail-closed: canonical-but-not-loaded returns [] (NEVER a silent broad read).
var _skuhReadModel = null;
function _skuhScopedActive() {
    if (_skuhApiMode_()) return false;   // API mode never takes the scoped GS read
    return typeof window !== 'undefined' && window.KM_SCOPED_PAGE_READS !== false &&
        window.KM && window.KM.DB && typeof window.KM.DB.loadScopedTables === 'function' &&
        // F1-7M-B2-HOTFIX: cache-independent cloud eligibility (cold _opDbCache==null is still scoped-active) — was
        // getDataSourceMode() === 'google-sheet', which forced the first scoped page per session onto legacy getOperationDb.
        window.KM.DB.isScopedReadEligible && window.KM.DB.isScopedReadEligible();
}
function _skuhKnowledgeItems() {
    if (_skuhScopedActive()) {
        if (_skuhReadModel && window.buildSkuKnowledgeItems) {
            return window.buildSkuKnowledgeItems(_skuhReadModel.skuDetails || [], _skuhReadModel.productFeatures || [], _skuhReadModel.skuHandbookSummaries || []);
        }
        return [];   // canonical but not yet loaded / load failed → fail-closed, NO broad read
    }
    return (window.KM && window.KM.DB && window.KM.DB.getSkuKnowledgeItems) ? window.KM.DB.getSkuKnowledgeItems() : [];
}

// SKU-DEV-INTEGRATION-PACK-1 (CANDIDATE): see sku-api-mode.js. ON only when the isolated entry installed a frozen window.KMSkuApiMode.
function _skuhApiMode_() { return !!(typeof window !== 'undefined' && window.KMSkuApiMode && window.KMSkuApiMode.active === true); }
function getSkuHandbookData() {
    if (_skuhApiMode_()) return [];   // never overrides / static demo arrays in API mode
    const all = [];

    // Knowledge items merged with product_features & summaries (scoped read-model in canonical mode; broad getter in Legacy).
    {
        var knowledgeItems = _skuhKnowledgeItems();
        if (knowledgeItems && knowledgeItems.length > 0) {
            knowledgeItems.forEach(function(item) {
                var lc = window.getNormalizedSkuStatus ? getNormalizedSkuStatus(item) : (item.lifecycle || 'Running in the Market');
                var img = window.getNormalizedSkuImage ? getNormalizedSkuImage(item) : (item.image || '');
                all.push({
                    sku: item.sku || '',
                    productName: item.productName || '',
                    productLine: item.productLine || item.category || '',
                    series: item.series || '',
                    brand: 'Kitchen Mama',
                    lifecycle: lc,
                    image: img,
                    shortDescription: item.displaySummary || '',
                    dimensions: item.itemDimensions || '',
                    weight: item.itemWeight || '',
                    material: item.material || '',
                    keyFeatures: (item.displayKeyPoints || []).join('|'),
                    sellingPoints: '',
                    useCases: '',
                    notes: '',
                    msrp: item.msrp || '',
                    sellingPrice: item.sellingPrice || '',
                    hscode: item.hsCode || item.hscode || '',
                    pm: item.pm || '',
                    isSellingMaterial: item.isSellingMaterial || false,
                    rawReferenceContent: item.rawReferenceContent || null
                });
            });
            return all;
        }
    }

    // Fallback: use override system
    if (window.getAllSkuDataWithOverrides) {
        const groups = getAllSkuDataWithOverrides();
        Object.entries(groups).forEach(([lifecycle, items]) => {
            items.forEach(item => {
                const normalized = normalizeSkuHandbookItem(item, lifecycle);
                const knowledge = getProductKnowledge(item.sku, item.series, item.category);
                Object.assign(normalized, knowledge);
                all.push(normalized);
            });
        });
    } else {
        (window.upcomingSkuData || []).forEach(item => {
            all.push(normalizeSkuHandbookItem(item, 'Upcoming SKU'));
        });
        (window.runningSkuData || []).forEach(item => {
            all.push(normalizeSkuHandbookItem(item, 'Running in the market'));
        });
        (window.phasingOutSkuData || []).forEach(item => {
            all.push(normalizeSkuHandbookItem(item, 'Phasing Out'));
        });
    }
    return all;
}

// Product knowledge database - based on Kitchen Mama brand
const PRODUCT_KNOWLEDGE = {
    // === Electric Can Openers ===
    'CO1100': {
        shortDescription: 'One-touch automatic electric can opener. Smooth edge cutting, no sharp edges. The original Kitchen Mama best-seller.',
        keyFeatures: 'One-touch operation|Smooth edge cutting (no sharp edges)|Ergonomic soft-grip handle|Battery powered (4x AA)|Works on most standard cans|Auto-stop when complete|Compact & portable|Lid lifts off with magnet',
        sellingPoints: 'Safest can opener for families with kids|No hand strain - perfect for seniors & arthritis|Opens cans in seconds with one button|No sharp edges on lid or can|#1 Best Seller on Amazon|Over 100,000+ 5-star reviews',
        useCases: 'Daily kitchen use|Elderly & arthritis-friendly|Camping & outdoor|Gift for parents/grandparents|RV & boat kitchens',
        material: 'ABS Plastic + Stainless Steel Cutting Blade'
    },
    'CO1150': {
        shortDescription: 'Auto 2.0 - upgraded electric can opener with improved motor, faster cutting speed, and modern trendy colorways.',
        keyFeatures: 'Upgraded 2.0 motor (30% faster)|One-touch smooth edge cutting|New trendy color options (Alpine Green, Morandi Blue, Marble)|Improved battery life|Universal fit for standard cans|Auto-stop mechanism|Magnetic lid holder|Sleek modern design',
        sellingPoints: 'Next-gen upgrade from best-selling CO1100|Faster opening speed|Premium color options for modern kitchens|Same safety features families love|Great for gifting|Aesthetic kitchen countertop display',
        useCases: 'Daily kitchen use|Modern kitchen aesthetic|Upgrade from CO1100|Holiday gift sets|Housewarming gifts|Wedding registry',
        material: 'ABS Plastic + Stainless Steel Cutting Blade'
    },
    'CO1200': {
        shortDescription: 'Mini electric can opener. Ultra-compact design for small kitchens and on-the-go use.',
        keyFeatures: 'Ultra-compact mini size|One-touch smooth edge cutting|Lightweight & portable|Battery powered (2x AA)|Fits in drawers easily|Auto-stop|Travel-friendly',
        sellingPoints: 'Smallest electric can opener on the market|Perfect for tiny kitchens & dorms|Easy to pack for travel|Same smooth-edge safety|Great stocking stuffer gift',
        useCases: 'Small apartments & dorms|Travel & camping|Office kitchen|Emergency kit|Gift for college students',
        material: 'ABS Plastic + Stainless Steel Blade'
    },
    'CO2102': {
        shortDescription: 'Electric can opener with built-in knife sharpener. Two kitchen tools in one compact device.',
        keyFeatures: 'Electric can opener + knife sharpener combo|One-touch smooth edge cutting|2-stage knife sharpening system|Battery powered|Compact 2-in-1 design|Auto-stop|Space-saving',
        sellingPoints: 'Two tools in one - saves counter space|Keep knives sharp without separate sharpener|Same safe smooth-edge cutting|Great value combo product|Unique gift idea',
        useCases: 'Small kitchens needing multi-function tools|Knife maintenance + can opening|Gift for home cooks|RV & boat (space-saving)',
        material: 'ABS Plastic + Stainless Steel + Ceramic Sharpener'
    },
    'CO2300': {
        shortDescription: 'Electric can opener with built-in bottle opener. Versatile kitchen companion for cans and bottles.',
        keyFeatures: 'Electric can opener + bottle opener combo|One-touch smooth edge cutting|Built-in bottle cap opener|Battery powered (4x AA)|Ergonomic design|Auto-stop|Multi-function',
        sellingPoints: 'Opens both cans and bottles|No need for separate bottle opener|Same safe smooth-edge technology|Convenient all-in-one tool|Great for parties & entertaining',
        useCases: 'Kitchen multi-tasking|Party & entertaining|BBQ & outdoor cooking|Gift for beer/soda lovers|Everyday convenience',
        material: 'ABS Plastic + Stainless Steel Blade'
    },
    'CO2600': {
        shortDescription: 'Electric can opener with food-safe container lid. Opens can and provides a reusable storage lid.',
        keyFeatures: 'Electric can opener + snap-on storage lid|One-touch smooth edge cutting|Includes reusable silicone lid|Keeps opened cans fresh in fridge|Battery powered|Auto-stop|BPA-free lid',
        sellingPoints: 'No more plastic wrap on opened cans|Reusable lid saves money & reduces waste|Same safe smooth-edge cutting|Eco-friendly kitchen solution|Unique problem-solving product',
        useCases: 'Storing half-used cans|Reducing food waste|Pet food cans (store leftovers)|Eco-conscious kitchens|Meal prep',
        material: 'ABS Plastic + Stainless Steel Blade + Silicone Lid'
    },
    'CO5600': {
        shortDescription: 'Premium electric can opener with rechargeable USB-C battery. No disposable batteries needed.',
        keyFeatures: 'USB-C rechargeable battery|One-touch smooth edge cutting|No disposable batteries needed|LED charging indicator|Long battery life (100+ cans per charge)|Premium build quality|Auto-stop|Magnetic lid holder',
        sellingPoints: 'Never buy batteries again|Eco-friendly rechargeable design|Premium feel & build quality|USB-C universal charging|Best for daily heavy use|Modern sustainable kitchen',
        useCases: 'Daily heavy use households|Eco-conscious consumers|Premium kitchen upgrade|Gift for sustainability-minded people|Commercial/restaurant light use',
        material: 'ABS Plastic + Stainless Steel Blade + Li-ion Battery'
    },
    'CO0560': {
        shortDescription: 'Classic electric can opener. Reliable everyday kitchen essential with proven performance.',
        keyFeatures: 'One-touch operation|Smooth edge cutting|Battery powered|Reliable classic design|Universal can fit|Auto-stop|Easy to clean',
        sellingPoints: 'Proven reliable performance|Simple & straightforward|Affordable entry point|Same safety features|Great everyday workhorse',
        useCases: 'Daily kitchen use|Budget-friendly option|Replacement for old can openers|Basic kitchen setup',
        material: 'ABS Plastic + Stainless Steel Blade'
    },
    // === Manual Openers ===
    'MO5600': {
        shortDescription: 'Manual can opener with smooth edge cutting technology. No electricity needed, portable and reliable.',
        keyFeatures: 'Smooth edge cut (no sharp edges)|Manual operation - no batteries needed|Heavy-duty stainless steel blade|Ergonomic soft-grip handles|Built-in bottle opener|Compact & lightweight|Rust-resistant|Oversized turning knob',
        sellingPoints: 'Safe smooth edge - no cuts ever|Always works - no batteries or charging|Durable stainless steel construction|Comfortable even for extended use|Multi-function with bottle opener|Perfect backup tool',
        useCases: 'Emergency preparedness|Camping & hiking|RV & boat|Power outage backup|Everyday kitchen use|Outdoor adventures',
        material: 'Stainless Steel + TPR Soft Grip Handle'
    },
    // === Silicone Products - Waltzgrip Series ===
    'SP3020': {
        shortDescription: 'Waltzgrip silicone tongs. Heat-resistant, non-slip grip, perfect for cooking, grilling, and serving.',
        keyFeatures: 'Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone tips|Ergonomic Waltzgrip handle|Locking mechanism for storage|Non-slip grip|Safe for non-stick cookware|Dishwasher safe|Pull-to-lock design',
        sellingPoints: "Won't scratch non-stick pans|Comfortable grip for long cooking sessions|Easy lock for compact storage|Heat-safe silicone tips|Stylish colors match any kitchen",
        useCases: 'Grilling & BBQ|Stir-frying|Serving salads|Pasta handling|Flipping meats',
        material: 'Food-grade Silicone Tips + Stainless Steel + PP Handle'
    },
    'SP3120': {
        shortDescription: 'Waltzgrip silicone basting brushes with ergonomic handle. Heat-resistant, BPA-free, dishwasher safe.',
        keyFeatures: 'Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Ergonomic Waltzgrip handle|Dishwasher safe|No bristle shedding|Even sauce distribution|Hanging hole for storage|Angled brush head',
        sellingPoints: "Won't shed bristles like traditional brushes|Safe for non-stick cookware|Easy to clean - dishwasher safe|Comfortable grip reduces hand fatigue|Vibrant colors to match any kitchen|Hygienic - no bacteria buildup",
        useCases: 'BBQ & grilling (sauce/marinade)|Baking (egg wash, butter)|Marinading meats|Oiling pans & griddles|Sauce application on pastries',
        material: 'Food-grade Silicone + PP Handle'
    },
    'SP3210': {
        shortDescription: 'Waltzgrip silicone slotted turner/spatula. Ideal for draining grease while flipping foods.',
        keyFeatures: 'Slotted design for grease drainage|Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Safe for non-stick cookware|Ergonomic Waltzgrip handle|Flexible yet sturdy|Dishwasher safe',
        sellingPoints: "Drains grease while flipping - healthier cooking|Won't scratch non-stick pans|Flexible edge slides under food easily|Comfortable grip|Easy to clean",
        useCases: 'Frying bacon & sausages|Flipping burgers (drain grease)|Fish fillets|Hash browns|Fried eggs',
        material: 'Food-grade Silicone + PP Handle'
    },
    'SP3320': {
        shortDescription: 'Waltzgrip silicone solid spoon. Perfect for stirring, mixing, and serving soups and sauces.',
        keyFeatures: 'Deep spoon bowl for scooping|Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Safe for non-stick cookware|Ergonomic Waltzgrip handle|Non-stick surface|Dishwasher safe',
        sellingPoints: "Deep bowl holds more liquid|Won't scratch pots & pans|Comfortable for stirring large pots|Easy to clean|Vibrant kitchen colors",
        useCases: 'Stirring soups & stews|Serving sauces|Mixing batters|Scooping grains & rice|Everyday cooking',
        material: 'Food-grade Silicone + PP Handle'
    },
    'SP3410': {
        shortDescription: 'Waltzgrip silicone pancake turner/spatula. Flexible thin edge, heat-resistant, perfect for flipping delicate foods.',
        keyFeatures: 'Thin flexible edge for easy sliding|Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Safe for non-stick cookware|Ergonomic Waltzgrip handle|Wide surface area|Dishwasher safe|Beveled edge',
        sellingPoints: "Perfect flip every time - thin flexible edge|Won't scratch non-stick pans|Comfortable grip for extended cooking|Easy to clean|Great for pancakes, eggs, fish, burgers",
        useCases: 'Pancakes & crepes|Eggs (fried, omelettes)|Fish fillets|Burgers & patties|Cookies & baking sheets',
        material: 'Food-grade Silicone + PP Handle'
    },
    'SP5020': {
        shortDescription: 'Waltzgrip silicone ladle. Deep bowl for serving soups, stews, and sauces with precision.',
        keyFeatures: 'Deep ladle bowl (4oz capacity)|Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Pour spout for drip-free serving|Ergonomic Waltzgrip handle|Safe for non-stick cookware|Dishwasher safe',
        sellingPoints: "Drip-free pouring spout|Deep bowl serves generous portions|Won't scratch pots|Comfortable long handle|Easy to clean",
        useCases: 'Serving soups & stews|Ladling sauces & gravies|Punch bowls|Portioning batters|Hot pot cooking',
        material: 'Food-grade Silicone + PP Handle'
    },
    'SP5120': {
        shortDescription: 'Waltzgrip silicone skimmer/strainer spoon. Perfect for removing food from hot liquids.',
        keyFeatures: 'Fine mesh-style holes for straining|Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Large surface area|Ergonomic Waltzgrip handle|Safe for non-stick cookware|Dishwasher safe',
        sellingPoints: "Strains liquid while scooping food|Large head covers more area|Won't scratch pots|Comfortable grip|Versatile kitchen tool",
        useCases: 'Skimming foam from broths|Removing dumplings from water|Frying (removing food from oil)|Blanching vegetables|Hot pot cooking',
        material: 'Food-grade Silicone + PP Handle'
    },
    'SP5023': {
        shortDescription: 'Waltzgrip silicone whisk. Flexible silicone-coated wires safe for non-stick cookware.',
        keyFeatures: 'Silicone-coated wires|Heat resistant up to 480\u00b0F/250\u00b0C|Safe for non-stick cookware|Ergonomic Waltzgrip handle|Flexible yet effective whisking|Dishwasher safe|No scratching',
        sellingPoints: "Won't scratch non-stick pans|Silicone coating is heat-safe|Comfortable grip|Quiet whisking (no metal clanging)|Easy to clean",
        useCases: 'Whisking eggs|Making sauces & gravies|Mixing batters|Salad dressings|Hot beverages',
        material: 'Silicone-coated Steel Wires + PP Handle'
    },
    'SP5051': {
        shortDescription: 'Kitchen Mama silicone utensil set. Complete cooking set with holder stand.',
        keyFeatures: 'Complete utensil set with holder|Heat resistant up to 480\u00b0F/250\u00b0C|BPA-free food-grade silicone|Safe for non-stick cookware|Ergonomic handles|Dishwasher safe|Matching color set',
        sellingPoints: 'Complete set - everything you need|Matching colors look great on counter|Safe for all cookware|Easy to clean|Great gift set',
        useCases: 'Complete kitchen setup|Housewarming gift|Wedding registry|Replacing old utensils|Kitchen makeover',
        material: 'Food-grade Silicone + PP Handles + Holder'
    },
    // === Gadgets & Accessories ===
    'GA0150': {
        shortDescription: 'Kitchen Mama bag sealer. Portable heat sealer for keeping snacks and food bags fresh.',
        keyFeatures: 'Portable handheld design|Heat-seal technology|Works on most plastic bags|Battery powered (2x AA)|Compact & lightweight|Magnetic for fridge mounting|One-hand operation',
        sellingPoints: 'Keep snacks fresh longer|No more bag clips needed|Portable - take anywhere|Easy one-hand operation|Great for chip bags, frozen food bags',
        useCases: 'Sealing chip & snack bags|Frozen food storage|Camping & travel|Office snack storage|Pet food bags',
        material: 'ABS Plastic + Ceramic Heating Element'
    },
    'GA0450': {
        shortDescription: 'Kitchen Mama electric salt & pepper grinder. One-touch grinding with adjustable coarseness.',
        keyFeatures: 'One-touch electric grinding|Adjustable coarseness (fine to coarse)|Ceramic grinding mechanism|Battery powered|LED light illuminates food|Clear window shows fill level|Ergonomic one-hand design',
        sellingPoints: 'Grind with one hand while cooking|LED light helps see seasoning on food|Adjustable from fine to coarse|Ceramic grinder never rusts|Stylish countertop display',
        useCases: 'Cooking & seasoning|Table-side grinding|BBQ & grilling|Meal prep|Gift for home chefs',
        material: 'ABS Plastic + Ceramic Grinder + Acrylic Window'
    },
    'GA3120': {
        shortDescription: 'Kitchen Mama electric milk frother. Create cafe-quality foam for lattes, cappuccinos, and more.',
        keyFeatures: 'Powerful motor for thick foam|Dual-speed (froth & mix)|Stainless steel whisk head|Battery powered (2x AA)|Lightweight & portable|Easy to clean|Works with all milk types',
        sellingPoints: 'Cafe-quality foam at home|Works with dairy & plant milks|Dual speed for different drinks|Portable - great for travel|Saves money vs coffee shops',
        useCases: 'Lattes & cappuccinos|Matcha latte|Hot chocolate|Protein shake mixing|Bulletproof coffee',
        material: 'ABS Plastic + Stainless Steel Whisk'
    },
    // === Specialty ===
    'SP0650': {
        shortDescription: 'Silicone oven mitts with quilted cotton lining. Heat-resistant, non-slip grip, waterproof.',
        keyFeatures: 'Heat resistant up to 480\u00b0F/250\u00b0C|Waterproof silicone exterior|Quilted cotton lining for comfort|Non-slip textured grip|Extra long cuff protects forearms|BPA-free|Machine washable',
        sellingPoints: 'Waterproof - no more wet potholder burns|Non-slip grip on hot dishes|Extra long protects arms|Comfortable cotton lining|Easy to clean',
        useCases: 'Oven & baking|Grilling|Handling hot pots & pans|Microwave use|Dutch oven cooking',
        material: 'Silicone + Quilted Cotton Lining'
    },
    'SP0750': {
        shortDescription: 'Silicone trivets/pot holders. Heat-resistant mats to protect countertops and tables.',
        keyFeatures: 'Heat resistant up to 480\u00b0F/250\u00b0C|Non-slip surface|BPA-free food-grade silicone|Flexible & stackable|Dishwasher safe|Multi-use (trivet, jar opener, spoon rest)|Honeycomb design',
        sellingPoints: 'Protects countertops from heat damage|Non-slip - pots won\'t slide|Multi-function (trivet + jar opener + spoon rest)|Easy to store - stackable|Vibrant colors',
        useCases: 'Hot pot/pan placement|Jar opening grip|Spoon rest|Table protection|Baking mat',
        material: 'Food-grade Silicone'
    },
    'MF1000': {
        shortDescription: 'Kitchen Mama electric food chopper. One-touch chopping for vegetables, fruits, nuts, and more.',
        keyFeatures: 'Powerful motor for quick chopping|One-touch pulse operation|Stainless steel blades|BPA-free bowl (2-cup capacity)|Non-slip base|Dishwasher-safe parts|Compact storage',
        sellingPoints: 'Chop vegetables in seconds|No more tears from onions|Consistent uniform cuts|Easy to clean|Saves prep time',
        useCases: 'Chopping onions & garlic|Making salsa & guacamole|Baby food prep|Nut chopping|Herb mincing',
        material: 'ABS Plastic + Stainless Steel Blades + BPA-free Bowl'
    },
    'MG0110': {
        shortDescription: 'Kitchen Mama electric egg cooker. Perfectly cooked eggs every time - soft, medium, or hard boiled.',
        keyFeatures: 'Cooks up to 6 eggs|Soft/medium/hard boil settings|Auto shut-off|Measuring cup included|Egg piercer built-in|Compact design|BPA-free|Audible alert when done',
        sellingPoints: 'Perfect eggs every single time|Set it and forget it|No more guessing cook times|Easy to use - just add water|Compact countertop footprint',
        useCases: 'Breakfast prep|Meal prep (batch cooking)|Hard boiled eggs for salads|Deviled eggs|Protein-rich snacks',
        material: 'BPA-free Plastic + Stainless Steel Heating Plate'
    },
    'SM1251': {
        shortDescription: 'Kitchen Mama sandwich maker. Makes perfectly sealed crustless sandwiches in minutes.',
        keyFeatures: 'Seals & cuts sandwiches|Removes crusts automatically|Non-stick cooking plates|Indicator lights (power & ready)|Compact upright storage|Cool-touch handle|Makes sandwiches in 3-5 minutes',
        sellingPoints: 'Kids love crustless sealed sandwiches|Quick & easy lunch prep|Non-stick - easy cleanup|Compact storage|Fun shapes kids enjoy',
        useCases: "Kids' school lunches|Quick breakfast|After-school snacks|Camping meals|Dorm room cooking",
        material: 'BPA-free Plastic + Non-stick Coated Plates'
    },
    'MF0023': {
        shortDescription: 'Kitchen Mama electric hand mixer. Lightweight, powerful mixing for baking and cooking.',
        keyFeatures: 'Multiple speed settings|Lightweight ergonomic design|Stainless steel beaters|Eject button for easy removal|Compact storage|Powerful motor|Low noise operation',
        sellingPoints: 'Lightweight - no arm fatigue|Powerful enough for thick batters|Easy beater ejection|Compact storage|Affordable baking essential',
        useCases: 'Baking (cakes, cookies)|Whipping cream|Mixing batters|Mashed potatoes|Meringues',
        material: 'ABS Plastic + Stainless Steel Beaters'
    }
};

function getProductKnowledge(sku, series, category) {
    if (_skuhApiMode_()) return {};   // PRODUCT_KNOWLEDGE (static text) is not a source in API mode
    const knowledge = PRODUCT_KNOWLEDGE[series] || {};
    const lang = window.i18n ? i18n.getLang() : 'en';
    if (lang === 'zh') {
        // Try Chinese translation first, fallback to English
        const zhDesc = tProduct(series, 'shortDescription');
        const zhFeatures = tProduct(series, 'keyFeatures');
        const zhSelling = tProduct(series, 'sellingPoints');
        const zhUses = tProduct(series, 'useCases');
        return {
            shortDescription: zhDesc || knowledge.shortDescription || '',
            keyFeatures: zhFeatures || knowledge.keyFeatures || '',
            sellingPoints: zhSelling || knowledge.sellingPoints || '',
            useCases: zhUses || knowledge.useCases || '',
            material: knowledge.material || ''
        };
    }
    return {
        shortDescription: knowledge.shortDescription || '',
        keyFeatures: knowledge.keyFeatures || '',
        sellingPoints: knowledge.sellingPoints || '',
        useCases: knowledge.useCases || '',
        material: knowledge.material || ''
    };
}

function applySkuHandbookFilters(items) {
    let filtered = items;
    const s = SkuHandbookState;

    if (s.search) {
        const q = s.search.toLowerCase();
        filtered = filtered.filter(i => {
            var base = (i.sku || '').toLowerCase().includes(q) ||
                (i.productName || '').toLowerCase().includes(q) ||
                (i.series || '').toLowerCase().includes(q) ||
                (i.productLine || '').toLowerCase().includes(q);
            if (base) return true;
            // Search in displaySummary / keyFeatures / rawReferenceContent
            if ((i.shortDescription || i.displaySummary || '').toLowerCase().includes(q)) return true;
            if ((i.keyFeatures || '').toLowerCase().includes(q)) return true;
            var raw = i.rawReferenceContent;
            if (raw) {
                if ((raw.productTitle || '').toLowerCase().includes(q)) return true;
                if ((raw.productDescription || '').toLowerCase().includes(q)) return true;
                if ((raw.genericKeyword || '').toLowerCase().includes(q)) return true;
                if (raw.bulletPoints && raw.bulletPoints.some(function(b) { return b.toLowerCase().includes(q); })) return true;
            }
            return false;
        });
    }
    if (s.productLine.length > 0) {
        filtered = filtered.filter(i => s.productLine.includes(i.productLine));
    }
    if (s.brand.length > 0) {
        filtered = filtered.filter(i => s.brand.includes(i.brand));
    }
    if (s.lifecycle.length > 0) {
        filtered = filtered.filter(i => s.lifecycle.includes(i.lifecycle));
    }
    return filtered;
}

function groupSkuHandbookItems(items) {
    const groups = {};
    items.forEach(item => {
        const lc = item.lifecycle || 'Other';
        const pl = item.productLine || 'Uncategorized';
        const sr = item.series || 'No Series';
        if (!groups[lc]) groups[lc] = {};
        if (!groups[lc][pl]) groups[lc][pl] = {};
        if (!groups[lc][pl][sr]) groups[lc][pl][sr] = [];
        groups[lc][pl][sr].push(item);
    });
    return groups;
}

// Product Line / Brand / Lifecycle use the SHARED multi-select filter (KM.ui.multiFilter). Selection is an
// array in SkuHandbookState ([] = all, consumed by applySkuHandbookFilters); mounting is idempotent so a
// data reload just refreshes options (no duplicate listeners). Instant apply (onChange → re-render).
function _skuhMountFilter(filterId, stateKey, label, allText, values) {
    var mount = document.getElementById('skuh-mount-' + filterId);
    if (!mount || !(window.KM && window.KM.ui && window.KM.ui.multiFilter)) return;
    window.KM.ui.multiFilter.create({
        mount: mount,
        filterId: 'skuh-' + filterId,
        label: label,
        allText: allText,
        options: values,
        selectedValues: SkuHandbookState[stateKey] || [],
        onChange: function (vals) {
            SkuHandbookState[stateKey] = vals;   // [] = all
            renderSkuHandbookGroups(applySkuHandbookFilters(getSkuHandbookData()));
        }
    });
}
function renderSkuHandbookFilters() {
    var data = getSkuHandbookData();
    var productLines = [...new Set(data.map(i => i.productLine).filter(Boolean))].sort();
    var brands = [...new Set(data.map(i => i.brand).filter(Boolean))].sort();
    var lifecycles = ['Upcoming SKU', 'Running in the Market', 'Phasing Out', 'Closure'];
    _skuhMountFilter('productline', 'productLine', 'Product Line', 'All Product Lines', productLines);
    _skuhMountFilter('brand', 'brand', 'Brand', 'All Brands', brands);
    _skuhMountFilter('lifecycle', 'lifecycle', 'Lifecycle', 'All Lifecycle', lifecycles);
}

function renderSkuHandbookStats(data) {
    const statsEl = document.getElementById('skuh-stats');
    if (!statsEl) return;
    const total = data.length;
    const running = data.filter(i => i.lifecycle === 'Running in the Market' || i.lifecycle === 'Running in the market').length;
    const upcoming = data.filter(i => i.lifecycle === 'Upcoming SKU').length;
    const phasing = data.filter(i => i.lifecycle === 'Phasing Out').length;
    var mode = (window.KM && window.KM.DB && window.KM.DB.getDataSourceMode) ? window.KM.DB.getDataSourceMode() : 'mock';
    var modeBadge = mode === 'google-sheet' ? '<span class="skuh-stat skuh-stat--mode">Data: Google Sheet</span>' : '<span class="skuh-stat skuh-stat--mode">Data: Mock</span>';
    statsEl.innerHTML = `
        <div class="skuh-stat"><strong>${total}</strong> Total</div>
        <div class="skuh-stat"><strong>${running}</strong> Running</div>
        <div class="skuh-stat"><strong>${upcoming}</strong> Upcoming</div>
        <div class="skuh-stat"><strong>${phasing}</strong> Phasing Out</div>
        ${modeBadge}
    `;
}

// F1-7N-FB-4E-R3 §F — THE PLACEHOLDER USED TO MEAN TWO DIFFERENT THINGS, AND THAT IS WHY NOBODY COULD TELL A
// DATA PROBLEM FROM A HOSTING PROBLEM.
//
// A card showed the same 📦 icon whether (a) the row carries no image_url at all, or (b) the row carries one and
// the browser refused to load it — because the inline `onerror` replaced the container with the identical
// placeholder. Those two have completely different fixes (fill in the sheet vs fix the image host), and the page
// erased the difference before anyone could see it. §F.4 asks for the placeholder to be used only when the image
// is absent OR GENUINELY FAILS; being able to tell those apart is the prerequisite for that, and for §F.2's
// question about which cause is actually in play.
//
// So: ABSENT renders the placeholder, a FAILURE renders a different marked state, both carry a machine-readable
// data-skuh-img attribute and a title saying which, and both are COUNTED (window._skuhImageDiagnostic_).
//
// The url and alt are also ESCAPED. These are live spreadsheet strings interpolated straight into HTML
// attributes, and an unescaped quote in either one silently breaks the very tag that was supposed to show the
// image — a value on the row that renders as no image at all.
var _skuhImgStats = { absent: 0, present: 0, failed: 0, upgraded: 0, refused: 0 };
function _skuhAttr(v) {
    return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// NON-DESTRUCTIVE, unlike the inline handler it replaces: the failure marker swaps out THE IMG ONLY, never the
// container's innerHTML, so nothing else inside the card can be discarded by a failed image. Declared once,
// globally, instead of being re-inlined into every card.
window._skuhImgFailed = function (img) {
    try {
        if (!img || img.getAttribute('data-skuh-failed') === '1') return;
        img.setAttribute('data-skuh-failed', '1');
        _skuhImgStats.failed += 1;
        var box = document.createElement('div');
        box.className = 'skuh-placeholder';
        box.setAttribute('data-skuh-img', 'failed');
        box.setAttribute('title', 'An image URL is on record for this SKU but the browser could not load it. '
            + 'That is an image-hosting or permission problem, not missing data.');
        box.textContent = '⚠';
        if (img.parentNode) img.parentNode.replaceChild(box, img);
    } catch (e) { /* a diagnostic must never be able to break a card */ }
};
// Read-only counts, so "why are the images gone" has an answer instead of a guess.
window._skuhImageDiagnostic_ = function () {
    return {
        skus_with_image_url: _skuhImgStats.present,
        skus_without_image_url: _skuhImgStats.absent,
        // P1-B8C-R3-R2: a row that HAS a value which is not a usable image address. Counted apart
        // from "without", because the two are different data gaps with different fixes.
        skus_with_refused_image_reference: _skuhImgStats.refused,
        images_on_record_that_failed_to_load: _skuhImgStats.failed,
        http_urls_upgraded_to_https: _skuhImgStats.upgraded,
        note: 'skus_without_image_url is a DATA gap — fill in sku_details.image_url. '
            + 'images_on_record_that_failed_to_load is a HOSTING or permission problem at the image URL itself. '
            + 'They are different faults with different fixes, and they used to render identically.'
    };
};
/* P1-B8C-R3-R2 — THREE STATES, NOT TWO, AND THE THIRD USED TO PRODUCE `<img src="">`.
   classifySkuImageSource gained a REFUSED state at P1-B8C-R3, for a row that carries something which
   is not an image address. This function only ever special-cased ABSENT, so a refused reference fell
   through to the <img> branch with `cls.url === ''` — and an empty `src` resolves to the PAGE's own
   URL, which is a broken image drawn where a placeholder belongs. The refusal was working; the
   rendering of it was not.
   The two are kept APART rather than merged: "no url on the row" is a data gap an operator fills in,
   and "the row holds something that is not an address" is a data gap an operator CORRECTS. The title
   says which, because that is the only place the difference reaches a person. */
function _skuhImgHtml(item, failGlyph, extraStyle) {
    var cls = window.classifySkuImageSource ? classifySkuImageSource(item)
        : { state: (item && item.image) ? 'PRESENT' : 'ABSENT', url: (item && item.image) || '', note: null };
    if (cls.state === 'ABSENT') {
        _skuhImgStats.absent += 1;
        return '<div class="skuh-placeholder" data-skuh-img="absent"' + (extraStyle || '')
            + ' title="No image URL is on record for this SKU (sku_details.image_url is empty).">'
            + (failGlyph || '📦') + '</div>';
    }
    if (cls.state !== 'PRESENT' || !cls.url) {
        _skuhImgStats.refused += 1;
        return '<div class="skuh-placeholder" data-skuh-img="refused"' + (extraStyle || '')
            + ' title="sku_details.image_url holds a value that is not a usable image address ('
            + _skuhAttr(cls.reason || 'REFUSED') + ').">'
            + (failGlyph || '📦') + '</div>';
    }
    _skuhImgStats.present += 1;
    if (cls.note === 'UPGRADED_HTTP_TO_HTTPS') _skuhImgStats.upgraded += 1;
    return '<img src="' + _skuhAttr(cls.url) + '" alt="' + _skuhAttr(item && item.productName)
        + '" data-skuh-img="present" loading="lazy" onerror="window._skuhImgFailed(this)">';
}
function renderSkuCard(item) {
    const imgHtml = _skuhImgHtml(item);

    let badgeClass = 'skuh-badge--lifecycle';
    if (item.lifecycle === 'Upcoming SKU') badgeClass = 'skuh-badge--upcoming';
    if (item.lifecycle === 'Phasing Out') badgeClass = 'skuh-badge--phasing';
    if (item.lifecycle === 'Closure') badgeClass = 'skuh-badge--phasing';
    var sellingBadge = item.isSellingMaterial ? '<span class="skuh-badge skuh-badge--selling">Selling Material</span>' : '';

    return `
        <div class="skuh-card" onclick="openSkuDetailModal('${item.sku}')">
            <div class="skuh-card-img">${imgHtml}</div>
            <div class="skuh-card-body">
                <p class="skuh-card-name">${item.productName}</p>
                <p class="skuh-card-sku">${item.sku}</p>
                <div class="skuh-badges">
                    <span class="skuh-badge ${badgeClass}">${item.lifecycle}</span>
                    <span class="skuh-badge skuh-badge--category">${item.productLine}</span>
                    ${sellingBadge}
                </div>
            </div>
        </div>
    `;
}

function renderSkuHandbookGroups(filtered) {
    const container = document.getElementById('skuh-content');
    if (!container) return;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="skuh-empty">
                <p>No products found matching your filters.</p>
                <button onclick="clearSkuHandbookFilters()">Clear Filters</button>
            </div>
        `;
        return;
    }

    const groups = groupSkuHandbookItems(filtered);
    const lifecycleOrder = ['Running in the market', 'Running in the Market', 'Upcoming SKU', 'Phasing Out', 'Closure', 'Other'];
    let html = '';

    lifecycleOrder.forEach(lc => {
        if (!groups[lc]) return;
        const lcItems = Object.values(groups[lc]).flatMap(pl => Object.values(pl).flat());
        html += `<div class="skuh-lifecycle-group">
            <h3 class="skuh-lifecycle-title" onclick="toggleSkuhGroup(this)">
                <span class="skuh-arrow">▼</span>${lc}<span class="skuh-count">(${lcItems.length})</span>
            </h3>
            <div class="skuh-lifecycle-content">`;

        Object.keys(groups[lc]).sort().forEach(pl => {
            html += `<div class="skuh-productline-group">
                <h4 class="skuh-productline-title">${pl}</h4>`;

            Object.keys(groups[lc][pl]).sort().forEach(sr => {
                const items = groups[lc][pl][sr];
                html += `<div class="skuh-series-group">
                    <p class="skuh-series-title">${sr} (${items.length})</p>
                    <div class="skuh-card-grid">
                        ${items.map(renderSkuCard).join('')}
                    </div>
                </div>`;
            });

            html += '</div>';
        });

        html += '</div></div>';
    });

    container.innerHTML = html;
}

function renderSkuHandbook() {
    if (_skuhApiMode_()) { window.KMSkuApiMode.handbook.mount(); return; }
    // S4-R6 §7 - the refusal is checked HERE, ahead of getSkuHandbookData(), because that function is
    // where the demo fallback lives. Checking it afterwards would mean deciding what to show only after
    // the wrong thing had already been built.
    if (_skuhReadState === 'FAILED') { renderSkuHandbookFilters(); _skuhRenderReadFailure_(); return; }
    const allData = getSkuHandbookData();
    renderSkuHandbookFilters();
    renderSkuHandbookStats(allData);
    const filtered = applySkuHandbookFilters(allData);
    renderSkuHandbookGroups(filtered);
}

function openSkuDetailModal(sku) {
    if (_skuhApiMode_()) return;   // the legacy modal shows msrp / selling price; API mode uses its own Handbook panel
    const data = getSkuHandbookData();
    const item = data.find(i => i.sku === sku);
    if (!item) return;

    SkuHandbookState.selectedSku = sku;
    renderSkuDetailModal(item);

    const overlay = document.getElementById('skuh-modal-overlay');
    if (overlay) overlay.classList.add('is-open');
}

function closeSkuDetailModal() {
    SkuHandbookState.selectedSku = null;
    const overlay = document.getElementById('skuh-modal-overlay');
    if (overlay) overlay.classList.remove('is-open');
}

function renderSkuDetailModal(item) {
    const modal = document.getElementById('skuh-modal-body');
    if (!modal) return;

    // Same rule in the modal: absent and failed are different states and are reported as such.
    const imgHtml = _skuhImgHtml(item, 'IMG', ' style="font-size:3rem;color:#cbd5e1"');

    let badgeClass = 'skuh-badge--lifecycle';
    if (item.lifecycle === 'Upcoming SKU') badgeClass = 'skuh-badge--upcoming';
    if (item.lifecycle === 'Phasing Out' || item.lifecycle === 'Closure') badgeClass = 'skuh-badge--phasing';
    var sellingBadge = item.isSellingMaterial ? '<span class="skuh-badge skuh-badge--selling">Internal / Selling Material</span>' : '';

    // Summary source label
    var summarySourceLabel = '';
    if (item.summarySource === 'product_features_fallback') summarySourceLabel = 'Source: Product Features';
    else if (item.summarySource && item.summarySource.startsWith('handbook_summary')) summarySourceLabel = 'Source: Handbook Summary';
    else summarySourceLabel = 'Source: Not provided';

    // Key points
    var keyPoints = item.displayKeyPoints || (item.keyFeatures ? item.keyFeatures.split('|').filter(function(f){return f.trim();}) : []);
    var keyPointsHtml = '';
    if (keyPoints.length > 0) {
        keyPointsHtml = '<ul class="skuh-modal-list">' + keyPoints.slice(0, 5).map(function(f) { return '<li>' + f.trim() + '</li>'; }).join('') + '</ul>';
    } else {
        keyPointsHtml = '<p style="color:#94a3b8;font-style:italic;">No key features provided yet.</p>';
    }
    var kpSourceLabel = (item.keyPointsSource === 'product_features_bullets') ? 'Source: Product Features bullets' : 'Source: Not provided';

    // Selling material warning
    var sellingWarning = item.isSellingMaterial ? '<div class="skuh-modal-selling-warning">This SKU is used for internal selling material, packaging, spare parts, or operational reference. It may not be a consumer-facing product.</div>' : '';

    // Summary text
    var summaryText = item.displaySummary || item.shortDescription || 'Not provided yet.';

    // Raw reference content
    var rawRef = item.rawReferenceContent;
    var rawHtml = '';
    if (rawRef) {
        var rawBullets = (rawRef.bulletPoints || []).map(function(b, i) { return '<li><strong>Bullet ' + (i+1) + ':</strong> ' + b + '</li>'; }).join('');
        rawHtml = `
            <div class="skuh-modal-section skuh-raw-section">
                <h4 class="skuh-raw-toggle" onclick="this.parentElement.classList.toggle('is-open')">Raw Reference Content <span class="skuh-raw-arrow">▶</span></h4>
                <div class="skuh-raw-content">
                    <div class="skuh-modal-row"><span>Product Title</span><span>${rawRef.productTitle || '—'}</span></div>
                    <div class="skuh-modal-row"><span>Product Description</span></div>
                    <p style="font-size:0.8rem;color:#475569;margin:4px 0 8px;">${rawRef.productDescription || '—'}</p>
                    ${rawBullets ? '<ul class="skuh-modal-list" style="font-size:0.8rem;">' + rawBullets + '</ul>' : ''}
                    <div class="skuh-modal-row"><span>Generic Keyword</span></div>
                    <p style="font-size:0.75rem;color:#64748b;margin:4px 0;word-break:break-all;">${rawRef.genericKeyword || '—'}</p>
                </div>
            </div>`;
    }

    modal.innerHTML = `
        <div class="skuh-modal-img">${imgHtml}</div>
        <h3>${item.productName}</h3>
        <p class="skuh-modal-sku">${item.sku}</p>
        <div class="skuh-badges" style="margin-bottom:16px;">
            <span class="skuh-badge ${badgeClass}">${item.lifecycle}</span>
            <span class="skuh-badge skuh-badge--category">${item.productLine || item.category || ''}</span>
            <span class="skuh-badge skuh-badge--series">${item.series}</span>
            ${sellingBadge}
        </div>
        ${sellingWarning}
        <div class="skuh-modal-section">
            <h4>Employee-Friendly Summary</h4>
            <p style="font-size:0.85rem;line-height:1.6;color:#334155;">${summaryText}</p>
            <p class="skuh-source-label">${summarySourceLabel}</p>
        </div>
        <div class="skuh-modal-section">
            <h4>Key Features</h4>
            ${keyPointsHtml}
            <p class="skuh-source-label">${kpSourceLabel}</p>
        </div>
        <div class="skuh-modal-section">
            <h4>Basic Product Info</h4>
            <div class="skuh-modal-row"><span>SKU</span><span>${item.sku}</span></div>
            <div class="skuh-modal-row"><span>Product Name</span><span>${item.productName}</span></div>
            <div class="skuh-modal-row"><span>Category</span><span>${item.productLine || item.category || '—'}</span></div>
            <div class="skuh-modal-row"><span>Series</span><span>${item.series || '—'}</span></div>
            <div class="skuh-modal-row"><span>Lifecycle</span><span>${item.lifecycle || '—'}</span></div>
            <div class="skuh-modal-row"><span>AMZ ASIN</span><span>${item.amzAsin || item.amz_asin || '—'}</span></div>
            <div class="skuh-modal-row"><span>GS1 Code</span><span>${item.gs1Code || item.gs1_code || '—'}</span></div>
            <div class="skuh-modal-row"><span>GS1 Type</span><span>${item.gs1Type || item.gs1_type || '—'}</span></div>
            <div class="skuh-modal-row"><span>PM</span><span>${item.pm || '—'}</span></div>
            <div class="skuh-modal-row"><span>Item Dimensions</span><span>${item.itemDimensions || item.dimensions || '—'}</span></div>
            <div class="skuh-modal-row"><span>Item Weight</span><span>${item.itemWeight || item.weight || '—'}</span></div>
            <div class="skuh-modal-row"><span>Package Dimensions</span><span>${item.packageDimensions || '—'}</span></div>
            <div class="skuh-modal-row"><span>Package Weight</span><span>${item.packageWeight || '—'}</span></div>
            <div class="skuh-modal-row"><span>Carton Dimensions</span><span>${item.cartonDimensions || '—'}</span></div>
            <div class="skuh-modal-row"><span>Carton Weight</span><span>${item.cartonWeight || '—'}</span></div>
            <div class="skuh-modal-row"><span>Units per Carton</span><span>${item.unitsPerCarton || '—'}</span></div>
            <div class="skuh-modal-row"><span>HS Code</span><span>${item.hsCode || item.hscode || '—'}</span></div>
            <div class="skuh-modal-row"><span>Declared Value</span><span>${item.declaredValue || '—'}</span></div>
            <div class="skuh-modal-row"><span>Minimum Price</span><span>${item.minimumPrice || '—'}</span></div>
            <div class="skuh-modal-row"><span>MSRP</span><span>${item.msrp || '—'}</span></div>
            <div class="skuh-modal-row"><span>Selling Price</span><span>${item.sellingPrice || '—'}</span></div>
        </div>
        ${rawHtml}
    `;
}


function toggleSkuhGroup(el) {
    el.parentElement.classList.toggle('is-collapsed');
}

function clearSkuHandbookFilters() {
    SkuHandbookState.search = '';
    SkuHandbookState.productLine = [];
    SkuHandbookState.brand = [];
    SkuHandbookState.lifecycle = [];
    const searchInput = document.getElementById('skuh-filter-search');
    if (searchInput) searchInput.value = '';
    // Clear each shared-filter selection (the component syncs its own checkboxes + trigger text).
    ['productline', 'brand', 'lifecycle'].forEach(function (fid) {
        var mount = document.getElementById('skuh-mount-' + fid);
        if (mount && mount.__kmfCtl) mount.__kmfCtl.setSelected([]);
    });
    renderSkuHandbook();
}

// S4-R6 §7 - A FAILED READ WAS SHOWING TWENTY-FIVE PRODUCTS.
//
// The read itself was already fail-closed in the sense it set out to be: it refuses to fall back to a
// BROAD read, and it installs an empty scoped model so `_skuhKnowledgeItems()` returns []. What nobody
// followed through was what `getSkuHandbookData()` does with an empty knowledge set - it falls through
// to `getAllSkuDataWithOverrides()` and the built-in `upcomingSkuData` / `runningSkuData` /
// `phasingOutSkuData` arrays. Measured on a refused cold load: a fully populated handbook, 25 Total /
// 23 Running / 2 Upcoming, no message of any kind. The only hint was a "Data: Mock" badge, which reads
// as a configuration state rather than as "the read you are looking at failed".
//
// That is worse than the false empty §7 names, because an empty page at least prompts a reload. So the
// read now has a STATE, the state is consulted before any fallback content is assembled, and a failure
// renders a refusal carrying the real transport reason plus a Retry that issues exactly one new read.
// The demo arrays keep serving Legacy/demo mode, which is what they are for.
var _skuhReadState = 'IDLE';        // IDLE | LOADING | READY | FAILED
var _skuhReadError = null;

function _skuhErrLine_(err) {
    try {
        if (window.KM && window.KM.transport && typeof window.KM.transport.errorLine === 'function') {
            return window.KM.transport.errorLine(err);
        }
    } catch (e) {}
    return String((err && err.message) || 'read failed') + ' [' + String((err && err.code) || 'READ_FAILED') + ']';
}

// The refusal replaces the CONTENT only. Filters and the search box stay usable, because neither needs
// the knowledge tables and a page that disables its own controls on a transient network error is harder
// to recover from than one that does not.
function _skuhRenderReadFailure_() {
    var container = document.getElementById('skuh-content');
    if (!container) return;
    container.innerHTML =
        '<div class="skuh-read-error" role="alert" style="margin:12px 0;padding:12px 14px;border:1px solid #FCA5A5;' +
        'background:#FEF2F2;color:#B91C1C;border-radius:6px;font-size:13px;line-height:1.6;white-space:normal;' +
        'overflow-wrap:break-word;word-break:break-word;">' +
        '<strong>Could not load the SKU Handbook.</strong><br>' +
        _skuhEsc_(_skuhErrLine_(_skuhReadError)) +
        '<br>Nothing is shown in place of the products that were not read. ' +
        '<button type="button" class="btn btn-secondary" onclick="skuhRetryRead()" style="margin-top:8px;">Retry</button>' +
        '</div>';
    var stats = document.getElementById('skuh-stats');
    if (stats) stats.innerHTML = '';
}
function _skuhEsc_(v) {
    return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ONE new read per press. FAILED is cleared first so the guard below does not short-circuit it.
function skuhRetryRead() {
    if (_skuhApiMode_()) { window.KMSkuApiMode.handbook.retry(); return; }
    if (_skuhReadState === 'LOADING') return;
    _skuhReadState = 'IDLE';
    _skuhReadError = null;
    _skuhReadModel = null;
    _skuhLoadKnowledge_();
}
window.skuhRetryRead = skuhRetryRead;

function _skuhLoadKnowledge_() {
    if (_skuhApiMode_()) { window.KMSkuApiMode.handbook.retry(); return; }
    _skuhReadState = 'LOADING';
    window.KM.DB.loadScopedTables(['sku_details', 'product_features', 'sku_handbook_summaries'])
        .then(function (m) {
            _skuhReadModel = m; _skuhReadState = 'READY'; _skuhReadError = null;
            renderSkuHandbook();
        })
        .catch(function (err) {
            // Fail-closed, as before: an empty scoped model, NEVER a silent broad read. What is new is
            // that the failure is now VISIBLE instead of being dressed as content.
            _skuhReadModel = { skuDetails: [], productFeatures: [], skuHandbookSummaries: [] };
            _skuhReadState = 'FAILED'; _skuhReadError = err || null;
            renderSkuHandbook();
        });
}

function initSkuHandbook() {
    if (_skuhApiMode_()) { window.KMSkuApiMode.handbook.mount(); return; }
    updateSkuhLangButtons();
    // F1-7J-A3: canonical → bounded scoped read of the 3 knowledge tables (no whole-DB prime dependency), then render;
    // Legacy/demo → render from the broad getter. Fail-closed: on scoped-read failure render an empty knowledge set
    // (an empty scoped model), NEVER a silent broad read.
    if (_skuhScopedActive() && !_skuhReadModel) {
        _skuhLoadKnowledge_();
    } else {
        renderSkuHandbook();
    }

    // Bind free-text search (instant). The Product Line / Brand / Lifecycle dropdowns are the shared
    // KM.ui.multiFilter component (mounted in renderSkuHandbookFilters) — no page-local dropdown wiring.
    // S4-R6 §7 - BOUND ONCE. `#skuh-filter-search` survives every re-render and `initSkuHandbook` runs
    // on every mount, so each visit added another `input` handler to the same element: measured at +1
    // live listener per re-entry, each one re-filtering and re-rendering the whole group list on every
    // keystroke.
    const searchInput = document.getElementById('skuh-filter-search');
    if (searchInput && !searchInput._skuhSearchBound) {
        searchInput._skuhSearchBound = true;
        searchInput.addEventListener('input', function() {
            SkuHandbookState.search = this.value;
            const filtered = applySkuHandbookFilters(getSkuHandbookData());
            renderSkuHandbookGroups(filtered);
        });
    }
}


// --- i18n Integration ---
function t(key) {
    return window.i18n ? i18n.t('sku-handbook', key) : key;
}

function tProduct(series, field) {
    if (!window.i18n) return '';
    const lang = i18n.getLang();
    if (lang === 'en') return ''; // English uses PRODUCT_KNOWLEDGE directly
    const val = i18n.t('product-knowledge', series + '.' + field);
    return (val !== series + '.' + field) ? val : '';
}

function setSkuhLang(lang) {
    if (window.i18n) i18n.setLang(lang);
    updateSkuhLangButtons();
    renderSkuHandbook();
}

function updateSkuhLangButtons() {
    const lang = window.i18n ? i18n.getLang() : 'en';
    document.querySelectorAll('.skuh-lang-btn').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.lang === lang);
    });
    // Update static text
    const title = document.getElementById('skuh-title');
    const subtitle = document.getElementById('skuh-subtitle');
    if (title) title.textContent = t('pageTitle');
    if (subtitle) subtitle.textContent = t('pageSubtitle');
}

// Expose globals
window.initSkuHandbook = initSkuHandbook;
window.renderSkuHandbook = renderSkuHandbook;
window.openSkuDetailModal = openSkuDetailModal;
window.setSkuhLang = setSkuhLang;
window.updateSkuhLangButtons = updateSkuhLangButtons;
window.closeSkuDetailModal = closeSkuDetailModal;
window.toggleSkuhGroup = toggleSkuhGroup;
window.clearSkuHandbookFilters = clearSkuHandbookFilters;

// Ensure the SKU Handbook markup is present before initSkuHandbook runs.
// Idempotent: if #sku-handbook-section already exists, resolves immediately (no re-fetch, no
// duplicate). Loads the partial via KM.partialLoader; on any failure it warns and resolves (never throws).
function _ensureSkuHandbookMarkup() {
    if (document.getElementById('sku-handbook-section')) {
        return Promise.resolve(true);
    }
    if (window.KM && window.KM.partialLoader && window.KM.partialLoader.loadPartial) {
        return window.KM.partialLoader
            .loadPartial('sku-handbook', 'assets/html/pages/sku-handbook.html', '#sku-handbook-mount')
            .then(function() {
                if (!document.getElementById('sku-handbook-section')) {
                    console.warn('[SkuHandbook] partial loaded but #sku-handbook-section not found');
                }
                return true;
            })
            .catch(function(err) {
                console.warn('[SkuHandbook] failed to load partial:', err);
                return false;
            });
    }
    console.warn('[SkuHandbook] KM.partialLoader unavailable; markup not loaded.');
    return Promise.resolve(false);
}

// Lifecycle registration
if (window.KM && window.KM.lifecycle) {
    KM.lifecycle.register('sku-handbook-section', {
        mount() {
            // Markup is partial-loaded (Phase 3-9). Ensure it exists, then (re)apply the .active
            // class (showSection ran before the async injection on first open) and init.
            _ensureSkuHandbookMarkup().then(function() {
                var sec = document.getElementById('sku-handbook-section');
                if (sec) sec.classList.add('active');
                initSkuHandbook();
            });
        },
        unmount() { closeSkuDetailModal(); }
    });
}


// Debug helper
window.debugSkuHandbookLifecycleFilters = function() {
    var data = getSkuHandbookData();
    var lifecycles = data.map(function(i) { return i.lifecycle; });
    var distinct = [...new Set(lifecycles)].sort();
    var counts = {};
    lifecycles.forEach(function(lc) { counts[lc] = (counts[lc] || 0) + 1; });

    console.log('=== SKU Handbook Lifecycle Filter Debug ===');
    console.log('Total items:', data.length);
    console.log('Distinct lifecycle values:', distinct);
    console.log('Counts by lifecycle:', counts);
    console.log('Current filter state:', JSON.parse(JSON.stringify(SkuHandbookState.lifecycle)));
    console.log('LIFECYCLE_MAP:', LIFECYCLE_MAP);

    var panel = document.getElementById('skuh-panel-lifecycle');
    if (panel) {
        var opts = panel.querySelectorAll('input[type="checkbox"]:not([value=""])');
        console.log('Filter options in UI:', Array.from(opts).map(function(cb) { return { value: cb.value, checked: cb.checked }; }));
    }

    var unmapped = distinct.filter(function(v) { return v && !Object.values(LIFECYCLE_MAP).includes(v); });
    if (unmapped.length) console.warn('Unmapped lifecycle values:', unmapped);
};

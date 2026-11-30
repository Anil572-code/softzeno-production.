export type TableSurfaceMaterialFamily = "wood" | "stone" | "modern" | "glass" | "neutral";

export type TableSurfaceMaterialId =
  | "natural-oak"
  | "smoked-oak"
  | "walnut"
  | "dark-walnut"
  | "teak"
  | "ash"
  | "maple"
  | "mahogany"
  | "carrara-marble"
  | "calacatta-marble"
  | "nero-marquina"
  | "travertine"
  | "black-granite"
  | "slate"
  | "ivory-quartz"
  | "soapstone"
  | "warm-concrete"
  | "charcoal-concrete"
  | "ivory-laminate"
  | "taupe-laminate"
  | "olive-laminate"
  | "charcoal-laminate"
  | "steel-top"
  | "black-metal-top"
  | "brass-top"
  | "bronze-top"
  | "clear-glass"
  | "smoked-glass"
  | "frosted-glass"
  | "warm-white"
  | "ivory-neutral"
  | "sand-neutral"
  | "taupe-neutral"
  | "warm-grey"
  | "graphite-neutral"
  | "charcoal-neutral"
  | "black-neutral";

export type TableSurfacePatternId =
  | "straight-grain"
  | "wide-plank"
  | "herringbone"
  | "chevron"
  | "parquet"
  | "cross-grain"
  | "radial-grain"
  | "fine-vein"
  | "bold-vein"
  | "river-vein"
  | "travertine-lines"
  | "speckled-stone"
  | "natural-stone"
  | "solid"
  | "terrazzo"
  | "micro-speckle"
  | "brushed"
  | "ribbed"
  | "hammered"
  | "fine-texture"
  | "clear"
  | "smoked"
  | "frosted"
  | "reeded"
  | "fine-tint";

export type TableSurfaceMaterialVisual = {
  textColor: string;
  surface: string;
  edge: string;
  border: string;
  innerBorder: string;
  chairBase: string;
  highlight: string;
  lightSurface: boolean;
  translucent?: boolean;
  materialDetail?: string;
  materialDetailOpacity?: number;
  materialDepth?: string;
  materialDepthOpacity?: number;
};

export type TableSurfaceMaterialDefinition = {
  id: TableSurfaceMaterialId;
  label: string;
  family: TableSurfaceMaterialFamily;
  visual: TableSurfaceMaterialVisual;
};

export type TableSurfacePatternDefinition = {
  id: TableSurfacePatternId;
  label: string;
  families: readonly TableSurfaceMaterialFamily[];
  backgroundImage: string;
  tileWidth: number;
  tileHeight: number;
  opacity: number;
  blendMode: "normal" | "multiply" | "overlay" | "soft-light" | "screen";
};

const MATERIALS: readonly TableSurfaceMaterialDefinition[] = [
  {
    id: "natural-oak",
    label: "Natural Oak",
    family: "wood",
    visual: {
      textColor: "#fff8e9",
      surface: "linear-gradient(135deg,#d1a46b 0%,#a8733c 48%,#68401f 100%)",
      edge: "linear-gradient(145deg,#c18e55,#7a4926 64%,#3b210f)",
      border: "rgba(77,45,22,0.52)",
      innerBorder: "1px solid rgba(255,246,226,0.18)",
      chairBase: "#a86f3d",
      highlight:
        "linear-gradient(180deg,rgba(255,246,226,.18),transparent 34%)",
      lightSurface: false,
    },
  },
  {
    id: "smoked-oak",
    label: "Smoked Oak",
    family: "wood",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#756c62 0%,#50483f 52%,#29251f 100%)",
      edge: "linear-gradient(145deg,#675e54,#3e3730 66%,#1c1916)",
      border: "rgba(37,31,26,0.60)",
      innerBorder: "1px solid rgba(255,249,240,0.09)",
      chairBase: "#5a5148",
      highlight:
        "linear-gradient(180deg,rgba(255,249,240,.11),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "walnut",
    label: "Walnut",
    family: "wood",
    visual: {
      textColor: "#fff3db",
      surface: "linear-gradient(135deg,#875436 0%,#5b321f 52%,#29140b 100%)",
      edge: "linear-gradient(145deg,#77452a,#472315 64%,#170906)",
      border: "rgba(45,22,12,0.60)",
      innerBorder: "1px solid rgba(255,235,210,0.11)",
      chairBase: "#6f4028",
      highlight:
        "linear-gradient(180deg,rgba(255,235,210,.12),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "dark-walnut",
    label: "Dark Walnut",
    family: "wood",
    visual: {
      textColor: "#fff1d4",
      surface: "linear-gradient(135deg,#4a2a1f 0%,#28130d 54%,#0c0402 100%)",
      edge: "linear-gradient(145deg,#432318,#211009 66%,#060201)",
      border: "rgba(7,2,1,0.72)",
      innerBorder: "1px solid rgba(255,231,204,0.065)",
      chairBase: "#3a1e15",
      highlight:
        "linear-gradient(180deg,rgba(255,231,204,.08),transparent 28%)",
      lightSurface: false,
    },
  },
  {
    id: "teak",
    label: "Teak",
    family: "wood",
    visual: {
      textColor: "#fff8e8",
      surface: "linear-gradient(135deg,#c6873f 0%,#995a28 50%,#573014 100%)",
      edge: "linear-gradient(145deg,#ad6c33,#6d3817 66%,#2d1407)",
      border: "rgba(77,36,12,0.54)",
      innerBorder: "1px solid rgba(255,240,211,0.14)",
      chairBase: "#975d2e",
      highlight:
        "linear-gradient(180deg,rgba(255,240,211,.15),transparent 32%)",
      lightSurface: false,
    },
  },
  {
    id: "ash",
    label: "Ash",
    family: "wood",
    visual: {
      textColor: "#3f3022",
      surface: "linear-gradient(135deg,#eadbc2 0%,#ccb18c 52%,#98734d 100%)",
      edge: "linear-gradient(145deg,#e5cfad,#ad895f 68%,#6c4b2e)",
      border: "rgba(101,75,47,0.44)",
      innerBorder: "1px solid rgba(255,255,255,0.34)",
      chairBase: "#b9956b",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.24),transparent 34%)",
      lightSurface: true,
      materialDetail:
        "repeating-linear-gradient(88deg,transparent 0 13px,rgba(102,78,50,.08) 14px,transparent 16px 31px),linear-gradient(102deg,transparent 0 48%,rgba(255,255,255,.16) 50%,transparent 53%)",
      materialDetailOpacity: 0.34,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 50%,rgba(81,59,37,.12) 100%),linear-gradient(180deg,rgba(255,255,255,.08),transparent 40%,rgba(58,38,22,.08))",
      materialDepthOpacity: 0.62,
    },
  },
  {
    id: "maple",
    label: "Maple",
    family: "wood",
    visual: {
      textColor: "#3b2f24",
      surface: "linear-gradient(135deg,#f0d7ad 0%,#d9b77d 50%,#a87945 100%)",
      edge: "linear-gradient(145deg,#ead0a2,#bd8f55 66%,#77502d)",
      border: "rgba(102,73,43,0.42)",
      innerBorder: "1px solid rgba(255,255,255,0.30)",
      chairBase: "#c39862",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.22),transparent 34%)",
      lightSurface: true,
    },
  },
  {
    id: "mahogany",
    label: "Mahogany",
    family: "wood",
    visual: {
      textColor: "#fff4e5",
      surface: "linear-gradient(135deg,#85432f 0%,#5a241a 52%,#260c08 100%)",
      edge: "linear-gradient(145deg,#733725,#451a12 66%,#160503)",
      border: "rgba(47,17,11,0.62)",
      innerBorder: "1px solid rgba(255,236,219,0.10)",
      chairBase: "#6c3022",
      highlight: "linear-gradient(180deg,rgba(255,235,216,.11),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "carrara-marble",
    label: "Carrara Marble",
    family: "stone",
    visual: {
      textColor: "#1f2937",
      surface: "linear-gradient(138deg,#e7ebef 0%,#cbd2d9 42%,#f2f4f6 72%,#d6dce2 100%)",
      edge: "linear-gradient(145deg,#f4f7f9,#9da8b3 62%,#d5dce2)",
      border: "rgba(51,65,85,0.54)",
      innerBorder: "1px solid rgba(255,255,255,0.56)",
      chairBase: "#b5c0ca",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.24),transparent 38%)",
      lightSurface: true,
      materialDetail:
        "linear-gradient(63deg,transparent 0 31%,rgba(71,85,105,.18) 32%,rgba(255,255,255,.20) 33%,transparent 35% 100%),linear-gradient(118deg,transparent 0 62%,rgba(100,116,139,.13) 63%,transparent 65% 100%),linear-gradient(18deg,transparent 0 46%,rgba(255,255,255,.12) 47%,transparent 49% 100%)",
      materialDetailOpacity: 0.56,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 48%,rgba(51,65,85,.15) 100%),linear-gradient(180deg,rgba(255,255,255,.10),transparent 34%,rgba(71,85,105,.08))",
      materialDepthOpacity: 0.72,
    },
  },
  {
    id: "calacatta-marble",
    label: "Calacatta Marble",
    family: "stone",
    visual: {
      textColor: "#292524",
      surface: "linear-gradient(138deg,#f1eadc 0%,#d9ccb7 44%,#f7f3eb 72%,#cab99f 100%)",
      edge: "linear-gradient(145deg,#f8f3e9,#aa9167 62%,#dfd2bd)",
      border: "rgba(100,78,45,0.54)",
      innerBorder: "1px solid rgba(255,255,255,0.58)",
      chairBase: "#c8b89e",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.27),transparent 40%)",
      lightSurface: true,
      materialDetail:
        "linear-gradient(59deg,transparent 0 36%,rgba(130,99,52,.19) 37%,rgba(255,255,255,.16) 38%,transparent 41% 100%),linear-gradient(126deg,transparent 0 66%,rgba(93,76,54,.12) 67%,transparent 70% 100%),linear-gradient(8deg,transparent 0 53%,rgba(192,150,75,.10) 54%,transparent 56% 100%)",
      materialDetailOpacity: 0.58,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 48%,rgba(92,71,45,.16) 100%),linear-gradient(180deg,rgba(255,255,255,.10),transparent 36%,rgba(93,72,48,.08))",
      materialDepthOpacity: 0.72,
    },
  },
  {
    id: "nero-marquina",
    label: "Nero Marquina",
    family: "stone",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#252b34 0%,#0f141b 55%,#020617 100%)",
      edge: "linear-gradient(145deg,#343b46,#0b0f15 68%,#000000)",
      border: "rgba(226,232,240,0.24)",
      innerBorder: "1px solid rgba(255,255,255,0.11)",
      chairBase: "#242b35",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.14),transparent 36%)",
      lightSurface: false,
    },
  },
  {
    id: "travertine",
    label: "Travertine",
    family: "stone",
    visual: {
      textColor: "#40372e",
      surface: "linear-gradient(135deg,#dfd0ba 0%,#bda98e 52%,#8f7a61 100%)",
      edge: "linear-gradient(145deg,#d8c5aa,#a38b6d 68%,#695744)",
      border: "rgba(80,66,51,0.42)",
      innerBorder: "1px solid rgba(255,255,255,0.28)",
      chairBase: "#ad9678",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.20),transparent 36%)",
      lightSurface: true,
      materialDetail:
        "repeating-linear-gradient(0deg,transparent 0 8px,rgba(99,78,55,.11) 9px,transparent 11px 22px),linear-gradient(104deg,transparent 0 52%,rgba(255,255,255,.10) 54%,transparent 57%)",
      materialDetailOpacity: 0.52,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 46%,rgba(73,58,42,.16) 100%)",
      materialDepthOpacity: 0.66,
    },
  },
  {
    id: "black-granite",
    label: "Black Granite",
    family: "stone",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#34383e 0%,#171a1f 54%,#08090b 100%)",
      edge: "linear-gradient(145deg,#41464d,#15181c 68%,#030405)",
      border: "rgba(226,232,240,0.22)",
      innerBorder: "1px solid rgba(255,255,255,0.09)",
      chairBase: "#292d32",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.12),transparent 32%)",
      lightSurface: false,
    },
  },
  {
    id: "slate",
    label: "Slate",
    family: "stone",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#59636f 0%,#36404b 55%,#1c242d 100%)",
      edge: "linear-gradient(145deg,#4d5864,#29323c 66%,#111820)",
      border: "rgba(226,232,240,0.22)",
      innerBorder: "1px solid rgba(255,255,255,0.08)",
      chairBase: "#414b56",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.10),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "ivory-quartz",
    label: "Ivory Quartz",
    family: "stone",
    visual: {
      textColor: "#312e2b",
      surface: "linear-gradient(135deg,#f0eadf 0%,#ddd3c4 50%,#bbae9d 100%)",
      edge: "linear-gradient(145deg,#f7f2ea,#c7b8a4 65%,#938371)",
      border: "rgba(92,78,63,0.40)",
      innerBorder: "1px solid rgba(255,255,255,0.42)",
      chairBase: "#cfc2b0",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.22),transparent 36%)",
      lightSurface: true,
    },
  },
  {
    id: "soapstone",
    label: "Soapstone",
    family: "stone",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#53615d 0%,#303b38 52%,#151c1a 100%)",
      edge: "linear-gradient(145deg,#64716d,#2b3431 66%,#101513)",
      border: "rgba(15,23,20,0.58)",
      innerBorder: "1px solid rgba(255,255,255,0.10)",
      chairBase: "#414d49",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.10),transparent 32%)",
      lightSurface: false,
    },
  },
  {
    id: "warm-concrete",
    label: "Warm Concrete",
    family: "modern",
    visual: {
      textColor: "#292524",
      surface: "linear-gradient(135deg,#b4aa9e 0%,#94897d 54%,#73695f 100%)",
      edge: "linear-gradient(145deg,#a89d91,#766b60 68%,#4b433c)",
      border: "rgba(68,61,55,0.42)",
      innerBorder: "1px solid rgba(255,255,255,0.18)",
      chairBase: "#8d8277",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.12),transparent 30%)",
      lightSurface: true,
      materialDetail:
        "radial-gradient(circle at 18% 24%,rgba(255,255,255,.12) 0 1px,transparent 1.8px),radial-gradient(circle at 72% 68%,rgba(63,54,47,.12) 0 1px,transparent 1.8px),linear-gradient(118deg,transparent 0 46%,rgba(255,255,255,.07) 48%,transparent 52%)",
      materialDetailOpacity: 0.48,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 45%,rgba(54,48,43,.17) 100%)",
      materialDepthOpacity: 0.66,
    },
  },
  {
    id: "charcoal-concrete",
    label: "Charcoal Concrete",
    family: "modern",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#555b62 0%,#343a41 55%,#191e24 100%)",
      edge: "linear-gradient(145deg,#484f57,#292f36 68%,#11161c)",
      border: "rgba(226,232,240,0.20)",
      innerBorder: "1px solid rgba(255,255,255,0.07)",
      chairBase: "#3e454d",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.09),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "ivory-laminate",
    label: "Ivory Laminate",
    family: "modern",
    visual: {
      textColor: "#334155",
      surface: "linear-gradient(138deg,#ebe5da 0%,#d8d0c3 48%,#f2ede5 74%,#c5baab 100%)",
      edge: "linear-gradient(145deg,#f3eee6,#b4a797 64%,#8b7d6d)",
      border: "rgba(71,85,105,0.48)",
      innerBorder: "1px solid rgba(255,255,255,0.46)",
      chairBase: "#c7bbab",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.20),transparent 38%)",
      lightSurface: true,
      materialDetail:
        "repeating-linear-gradient(0deg,rgba(255,255,255,.08) 0 1px,transparent 1px 5px),repeating-linear-gradient(90deg,rgba(80,69,58,.045) 0 1px,transparent 1px 7px)",
      materialDetailOpacity: 0.48,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 52%,rgba(72,61,52,.13) 100%),linear-gradient(180deg,rgba(255,255,255,.08),transparent 38%,rgba(65,54,45,.06))",
      materialDepthOpacity: 0.68,
    },
  },
  {
    id: "taupe-laminate",
    label: "Taupe Laminate",
    family: "modern",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#9b8f83 0%,#776b61 55%,#544b44 100%)",
      edge: "linear-gradient(145deg,#8d8176,#655a51 68%,#3d3631)",
      border: "rgba(41,37,36,0.46)",
      innerBorder: "1px solid rgba(255,255,255,0.12)",
      chairBase: "#766a60",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.15),transparent 34%)",
      lightSurface: false,
    },
  },
  {
    id: "olive-laminate",
    label: "Olive Laminate",
    family: "modern",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#747b62 0%,#555c45 55%,#363d2b 100%)",
      edge: "linear-gradient(145deg,#687057,#49503b 68%,#2b3122)",
      border: "rgba(31,41,25,0.48)",
      innerBorder: "1px solid rgba(255,255,255,0.10)",
      chairBase: "#586047",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.13),transparent 34%)",
      lightSurface: false,
    },
  },
  {
    id: "charcoal-laminate",
    label: "Charcoal Laminate",
    family: "modern",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#36404c 0%,#1e2935 56%,#0f1720 100%)",
      edge: "linear-gradient(145deg,#303a46,#18222d 68%,#081019)",
      border: "rgba(148,163,184,0.24)",
      innerBorder: "1px solid rgba(255,255,255,0.065)",
      chairBase: "#28333f",
      highlight:
        "linear-gradient(180deg,rgba(255,255,255,.10),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "steel-top",
    label: "Brushed Steel",
    family: "modern",
    visual: {
      textColor: "#172033",
      surface: "linear-gradient(135deg,#e1e6eb 0%,#9ca7b2 50%,#59636d 100%)",
      edge: "linear-gradient(145deg,#edf1f4,#87939e 62%,#39434d)",
      border: "rgba(31,41,55,0.48)",
      innerBorder: "1px solid rgba(255,255,255,0.40)",
      chairBase: "#8c98a3",
      highlight: "linear-gradient(120deg,rgba(255,255,255,.30),transparent 32%,rgba(255,255,255,.08) 64%,transparent)",
      lightSurface: true,
    },
  },
  {
    id: "black-metal-top",
    label: "Blackened Steel",
    family: "modern",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#4b535b 0%,#272d33 52%,#0f1317 100%)",
      edge: "linear-gradient(145deg,#59626b,#22282e 64%,#090c0f)",
      border: "rgba(2,6,23,0.64)",
      innerBorder: "1px solid rgba(255,255,255,0.10)",
      chairBase: "#31383f",
      highlight: "linear-gradient(120deg,rgba(255,255,255,.13),transparent 36%)",
      lightSurface: false,
    },
  },
  {
    id: "brass-top",
    label: "Brushed Brass",
    family: "modern",
    visual: {
      textColor: "#291b08",
      surface: "linear-gradient(135deg,#e0c173 0%,#b08736 50%,#664610 100%)",
      edge: "linear-gradient(145deg,#efd58b,#9d7226 64%,#4b3108)",
      border: "rgba(79,52,8,0.48)",
      innerBorder: "1px solid rgba(255,247,211,0.28)",
      chairBase: "#ae8434",
      highlight: "linear-gradient(120deg,rgba(255,255,255,.26),transparent 34%)",
      lightSurface: true,
    },
  },
  {
    id: "bronze-top",
    label: "Aged Bronze",
    family: "modern",
    visual: {
      textColor: "#fff7e8",
      surface: "linear-gradient(135deg,#8b6841 0%,#5d452d 52%,#2d2116 100%)",
      edge: "linear-gradient(145deg,#9c774d,#4d3824 64%,#1d150e)",
      border: "rgba(42,29,17,0.58)",
      innerBorder: "1px solid rgba(255,244,224,0.12)",
      chairBase: "#6c5134",
      highlight: "linear-gradient(120deg,rgba(255,255,255,.13),transparent 36%)",
      lightSurface: false,
    },
  },
  {
    id: "clear-glass",
    label: "Clear Glass",
    family: "glass",
    visual: {
      textColor: "#1f2937",
      surface:
        "linear-gradient(138deg,rgba(197,222,235,.34),rgba(113,154,177,.18) 54%,rgba(35,65,82,.10) 100%)",
      edge: "linear-gradient(145deg,rgba(229,244,251,.80),rgba(82,129,154,.46) 64%,rgba(24,52,68,.32))",
      border: "rgba(67,137,166,0.64)",
      innerBorder: "1px solid rgba(255,255,255,0.42)",
      chairBase: "#7894a5",
      highlight:
        "linear-gradient(118deg,transparent 0 30%,rgba(255,255,255,.23) 32%,transparent 35% 100%)",
      lightSurface: true,
      translucent: true,
      materialDetail:
        "linear-gradient(118deg,transparent 0 22%,rgba(255,255,255,.22) 23%,transparent 25% 100%),linear-gradient(118deg,transparent 0 68%,rgba(186,230,253,.12) 69%,transparent 72% 100%),radial-gradient(ellipse at 50% 52%,rgba(125,211,252,.08),transparent 58%)",
      materialDetailOpacity: 0.72,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 42%,rgba(20,53,70,.18) 100%),linear-gradient(180deg,rgba(255,255,255,.10),transparent 30%,rgba(15,45,62,.09))",
      materialDepthOpacity: 0.82,
    },
  },
  {
    id: "smoked-glass",
    label: "Smoked Glass",
    family: "glass",
    visual: {
      textColor: "#f8fafc",
      surface:
        "linear-gradient(135deg,rgba(100,116,139,.58),rgba(30,41,59,.48) 58%,rgba(2,6,23,.40))",
      edge: "linear-gradient(145deg,rgba(148,163,184,.58),rgba(30,41,59,.52) 68%,rgba(2,6,23,.32))",
      border: "rgba(186,230,253,0.44)",
      innerBorder: "1px solid rgba(255,255,255,0.26)",
      chairBase: "#536575",
      highlight:
        "linear-gradient(120deg,transparent 0 28%,rgba(255,255,255,.22) 31%,transparent 35% 100%)",
      lightSurface: false,
      translucent: true,
      materialDetail:
        "linear-gradient(118deg,transparent 0 24%,rgba(255,255,255,.12) 25%,transparent 28% 100%),radial-gradient(ellipse at center,rgba(148,163,184,.06),transparent 60%)",
      materialDetailOpacity: 0.64,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 40%,rgba(2,6,23,.30) 100%)",
      materialDepthOpacity: 0.74,
    },
  },
  {
    id: "frosted-glass",
    label: "Frosted Glass",
    family: "glass",
    visual: {
      textColor: "#334155",
      surface:
        "linear-gradient(138deg,rgba(211,224,231,.68),rgba(162,183,195,.48) 54%,rgba(91,119,136,.28) 100%)",
      edge: "linear-gradient(145deg,rgba(237,246,250,.86),rgba(107,143,162,.56) 64%,rgba(45,73,89,.36))",
      border: "rgba(67,137,166,0.64)",
      innerBorder: "1px solid rgba(255,255,255,0.44)",
      chairBase: "#96aeba",
      highlight:
        "linear-gradient(120deg,transparent 0 30%,rgba(255,255,255,.21) 32%,transparent 36% 100%)",
      lightSurface: true,
      translucent: true,
      materialDetail:
        "repeating-linear-gradient(45deg,rgba(255,255,255,.08) 0 1px,transparent 1px 5px),repeating-linear-gradient(-45deg,rgba(36,71,89,.045) 0 1px,transparent 1px 7px),radial-gradient(ellipse at center,rgba(255,255,255,.09),transparent 58%)",
      materialDetailOpacity: 0.68,
      materialDepth:
        "radial-gradient(ellipse at center,transparent 38%,rgba(31,63,80,.20) 100%),linear-gradient(180deg,rgba(255,255,255,.08),transparent 32%,rgba(34,65,82,.10))",
      materialDepthOpacity: 0.82,
    },
  },
  {
    id: "warm-white",
    label: "Warm White",
    family: "neutral",
    visual: {
      textColor: "#253041",
      surface: "linear-gradient(135deg,#fbfaf6 0%,#f4f1e9 54%,#e8e3d8 100%)",
      edge: "linear-gradient(145deg,#ffffff,#e7e2d7 66%,#d5cfc2)",
      border: "rgba(71,85,105,0.28)",
      innerBorder: "1px solid rgba(255,255,255,0.72)",
      chairBase: "#eeeae1",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.32),transparent 38%)",
      lightSurface: true,
    },
  },
  {
    id: "ivory-neutral",
    label: "Ivory",
    family: "neutral",
    visual: {
      textColor: "#3f372c",
      surface: "linear-gradient(135deg,#f1eadb 0%,#e3d8c2 54%,#cfc0a5 100%)",
      edge: "linear-gradient(145deg,#f8f2e7,#d7c7ad 66%,#b9a487)",
      border: "rgba(91,73,51,0.32)",
      innerBorder: "1px solid rgba(255,255,255,0.52)",
      chairBase: "#dccdb4",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.26),transparent 36%)",
      lightSurface: true,
    },
  },
  {
    id: "sand-neutral",
    label: "Sand",
    family: "neutral",
    visual: {
      textColor: "#3a3024",
      surface: "linear-gradient(135deg,#d8c7a8 0%,#c0aa84 52%,#9d835e 100%)",
      edge: "linear-gradient(145deg,#e0d0b4,#b39b75 66%,#806848)",
      border: "rgba(77,61,40,0.34)",
      innerBorder: "1px solid rgba(255,255,255,0.34)",
      chairBase: "#b7a17c",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.21),transparent 35%)",
      lightSurface: true,
    },
  },
  {
    id: "taupe-neutral",
    label: "Taupe",
    family: "neutral",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#a49789 0%,#897b6e 54%,#665b51 100%)",
      edge: "linear-gradient(145deg,#b1a598,#7b6e62 66%,#50473f)",
      border: "rgba(51,43,37,0.38)",
      innerBorder: "1px solid rgba(255,255,255,0.18)",
      chairBase: "#86796c",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.16),transparent 34%)",
      lightSurface: false,
    },
  },
  {
    id: "warm-grey",
    label: "Warm Grey",
    family: "neutral",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#9b9993 0%,#777671 52%,#555651 100%)",
      edge: "linear-gradient(145deg,#aaa8a2,#6c6b66 66%,#41423f)",
      border: "rgba(39,39,36,0.40)",
      innerBorder: "1px solid rgba(255,255,255,0.16)",
      chairBase: "#777670",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.15),transparent 34%)",
      lightSurface: false,
    },
  },
  {
    id: "graphite-neutral",
    label: "Graphite",
    family: "neutral",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#555b63 0%,#3d4249 54%,#24292f 100%)",
      edge: "linear-gradient(145deg,#646b74,#353a41 66%,#191d22)",
      border: "rgba(2,6,23,0.52)",
      innerBorder: "1px solid rgba(255,255,255,0.11)",
      chairBase: "#41474f",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.12),transparent 32%)",
      lightSurface: false,
    },
  },
  {
    id: "charcoal-neutral",
    label: "Charcoal",
    family: "neutral",
    visual: {
      textColor: "#f8fafc",
      surface: "linear-gradient(135deg,#3b4046 0%,#292e34 54%,#171b20 100%)",
      edge: "linear-gradient(145deg,#484e55,#24292f 66%,#0d1014)",
      border: "rgba(2,6,23,0.62)",
      innerBorder: "1px solid rgba(255,255,255,0.09)",
      chairBase: "#2d3339",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.10),transparent 30%)",
      lightSurface: false,
    },
  },
  {
    id: "black-neutral",
    label: "Black",
    family: "neutral",
    visual: {
      textColor: "#ffffff",
      surface: "linear-gradient(135deg,#25282c 0%,#16191d 56%,#080a0c 100%)",
      edge: "linear-gradient(145deg,#30343a,#111419 66%,#030405)",
      border: "rgba(0,0,0,0.72)",
      innerBorder: "1px solid rgba(255,255,255,0.07)",
      chairBase: "#171a1e",
      highlight: "linear-gradient(180deg,rgba(255,255,255,.08),transparent 28%)",
      lightSurface: false,
    },
  },

] as const;

const PATTERNS: readonly TableSurfacePatternDefinition[] = [
  {
    id: "straight-grain",
    label: "Straight Grain",
    families: ["wood"],
    backgroundImage:
      "repeating-linear-gradient(90deg,rgba(255,245,225,.20) 0 1px,transparent 1px 14px),repeating-linear-gradient(92deg,transparent 0 7px,rgba(28,13,5,.14) 8px,transparent 10px 22px)",
    tileWidth: 42,
    tileHeight: 28,
    opacity: 0.34,
    blendMode: "soft-light",
  },
  {
    id: "wide-plank",
    label: "Wide Plank",
    families: ["wood"],
    backgroundImage:
      "repeating-linear-gradient(90deg,rgba(255,245,225,.16) 0 1px,transparent 1px 36px),repeating-linear-gradient(0deg,transparent 0 31px,rgba(31,15,6,.24) 32px,transparent 34px)",
    tileWidth: 72,
    tileHeight: 66,
    opacity: 0.35,
    blendMode: "soft-light",
  },
  {
    id: "herringbone",
    label: "Herringbone",
    families: ["wood"],
    backgroundImage:
      "linear-gradient(45deg,transparent 43%,rgba(255,245,225,.20) 44% 47%,transparent 48%),linear-gradient(-45deg,transparent 43%,rgba(27,13,5,.18) 44% 47%,transparent 48%)",
    tileWidth: 30,
    tileHeight: 30,
    opacity: 0.4,
    blendMode: "soft-light",
  },
  {
    id: "chevron",
    label: "Chevron",
    families: ["wood"],
    backgroundImage:
      "linear-gradient(55deg,transparent 44%,rgba(255,245,225,.26) 45% 48%,transparent 49%),linear-gradient(-55deg,transparent 44%,rgba(27,13,5,.22) 45% 48%,transparent 49%)",
    tileWidth: 42,
    tileHeight: 28,
    opacity: 0.44,
    blendMode: "soft-light",
  },
  {
    id: "parquet",
    label: "Parquet Blocks",
    families: ["wood"],
    backgroundImage:
      "linear-gradient(90deg,rgba(255,245,225,.15) 1px,transparent 1px),linear-gradient(rgba(27,13,5,.16) 1px,transparent 1px),linear-gradient(45deg,transparent 46%,rgba(255,245,225,.12) 48%,transparent 50%)",
    tileWidth: 36,
    tileHeight: 36,
    opacity: 0.39,
    blendMode: "soft-light",
  },
  {
    id: "cross-grain",
    label: "Cross Grain",
    families: ["wood"],
    backgroundImage:
      "repeating-linear-gradient(0deg,rgba(255,245,225,.15) 0 1px,transparent 1px 13px),repeating-linear-gradient(90deg,rgba(27,13,5,.14) 0 1px,transparent 1px 18px)",
    tileWidth: 36,
    tileHeight: 36,
    opacity: 0.31,
    blendMode: "soft-light",
  },
  {
    id: "radial-grain",
    label: "Radial Grain",
    families: ["wood"],
    backgroundImage:
      "repeating-radial-gradient(ellipse at center,rgba(255,245,225,.15) 0 1px,transparent 1px 9px),radial-gradient(ellipse at center,rgba(24,11,4,.18),transparent 70%)",
    tileWidth: 92,
    tileHeight: 72,
    opacity: 0.34,
    blendMode: "soft-light",
  },
  {
    id: "fine-vein",
    label: "Fine Vein",
    families: ["stone"],
    backgroundImage:
      "linear-gradient(64deg,transparent 0 42%,rgba(255,255,255,.42) 43%,transparent 44.5% 100%),linear-gradient(118deg,transparent 0 56%,rgba(71,85,105,.24) 57%,transparent 59% 100%)",
    tileWidth: 88,
    tileHeight: 72,
    opacity: 0.38,
    blendMode: "overlay",
  },
  {
    id: "bold-vein",
    label: "Bold Vein",
    families: ["stone"],
    backgroundImage:
      "linear-gradient(58deg,transparent 0 34%,rgba(255,255,255,.52) 35%,rgba(71,85,105,.30) 38%,transparent 42% 100%),linear-gradient(126deg,transparent 0 63%,rgba(255,255,255,.34) 64%,transparent 67% 100%)",
    tileWidth: 112,
    tileHeight: 92,
    opacity: 0.42,
    blendMode: "overlay",
  },
  {
    id: "river-vein",
    label: "River Vein",
    families: ["stone"],
    backgroundImage:
      "linear-gradient(24deg,transparent 0 28%,rgba(71,85,105,.26) 30%,rgba(255,255,255,.48) 32%,rgba(71,85,105,.18) 34%,transparent 37% 100%),linear-gradient(156deg,transparent 0 62%,rgba(255,255,255,.28) 64%,transparent 67% 100%)",
    tileWidth: 138,
    tileHeight: 96,
    opacity: 0.46,
    blendMode: "overlay",
  },
  {
    id: "travertine-lines",
    label: "Travertine Lines",
    families: ["stone"],
    backgroundImage:
      "repeating-linear-gradient(0deg,rgba(255,255,255,.20) 0 1px,transparent 1px 9px),repeating-linear-gradient(0deg,transparent 0 26px,rgba(65,52,39,.18) 27px,transparent 29px)",
    tileWidth: 54,
    tileHeight: 58,
    opacity: 0.36,
    blendMode: "soft-light",
  },
  {
    id: "speckled-stone",
    label: "Speckled Stone",
    families: ["stone"],
    backgroundImage:
      "radial-gradient(circle at 18% 26%,rgba(255,255,255,.44) 0 1.2px,transparent 1.8px),radial-gradient(circle at 72% 68%,rgba(15,23,42,.34) 0 1px,transparent 1.7px),radial-gradient(circle at 46% 42%,rgba(255,255,255,.28) 0 1px,transparent 1.7px)",
    tileWidth: 32,
    tileHeight: 28,
    opacity: 0.42,
    blendMode: "overlay",
  },
  {
    id: "natural-stone",
    label: "Natural Stone",
    families: ["stone"],
    backgroundImage:
      "radial-gradient(ellipse at 22% 44%,rgba(255,255,255,.34),transparent 35%),radial-gradient(ellipse at 76% 38%,rgba(15,23,42,.24),transparent 40%),linear-gradient(104deg,transparent 0 52%,rgba(255,255,255,.14) 54%,transparent 58%)",
    tileWidth: 96,
    tileHeight: 76,
    opacity: 0.36,
    blendMode: "soft-light",
  },
  {
    id: "solid",
    label: "None",
    families: ["modern", "neutral"],
    backgroundImage: "linear-gradient(transparent,transparent)",
    tileWidth: 40,
    tileHeight: 40,
    opacity: 0,
    blendMode: "normal",
  },
  {
    id: "terrazzo",
    label: "Terrazzo",
    families: ["modern"],
    backgroundImage:
      "radial-gradient(circle at 16% 22%,rgba(255,255,255,.42) 0 2px,transparent 2.8px),radial-gradient(circle at 68% 72%,rgba(15,23,42,.30) 0 1.8px,transparent 2.6px),radial-gradient(circle at 46% 38%,rgba(148,163,184,.42) 0 1.4px,transparent 2.2px)",
    tileWidth: 38,
    tileHeight: 34,
    opacity: 0.38,
    blendMode: "overlay",
  },
  {
    id: "micro-speckle",
    label: "Micro Speckle",
    families: ["modern"],
    backgroundImage:
      "radial-gradient(circle at 20% 28%,rgba(255,255,255,.35) 0 .7px,transparent 1.2px),radial-gradient(circle at 74% 68%,rgba(15,23,42,.28) 0 .7px,transparent 1.2px)",
    tileWidth: 18,
    tileHeight: 18,
    opacity: 0.34,
    blendMode: "soft-light",
  },
  {
    id: "brushed",
    label: "Brushed",
    families: ["modern"],
    backgroundImage:
      "repeating-linear-gradient(90deg,rgba(255,255,255,.18) 0 1px,transparent 1px 6px),linear-gradient(110deg,rgba(255,255,255,.16),transparent 44%,rgba(15,23,42,.14))",
    tileWidth: 34,
    tileHeight: 24,
    opacity: 0.32,
    blendMode: "soft-light",
  },
  {
    id: "ribbed",
    label: "Ribbed",
    families: ["modern"],
    backgroundImage:
      "repeating-linear-gradient(90deg,rgba(255,255,255,.20) 0 2px,rgba(15,23,42,.10) 2px 4px,transparent 4px 11px)",
    tileWidth: 22,
    tileHeight: 28,
    opacity: 0.42,
    blendMode: "soft-light",
  },
  {
    id: "hammered",
    label: "Hammered",
    families: ["modern"],
    backgroundImage:
      "radial-gradient(circle at 20% 24%,rgba(255,255,255,.28) 0 2px,rgba(15,23,42,.13) 2.5px,transparent 4px),radial-gradient(circle at 72% 66%,rgba(15,23,42,.16) 0 2px,rgba(255,255,255,.16) 2.5px,transparent 4px)",
    tileWidth: 30,
    tileHeight: 30,
    opacity: 0.38,
    blendMode: "soft-light",
  },
  {
    id: "fine-texture",
    label: "Fine Texture",
    families: ["modern"],
    backgroundImage:
      "repeating-linear-gradient(0deg,rgba(255,255,255,.10) 0 1px,transparent 1px 4px),repeating-linear-gradient(90deg,rgba(15,23,42,.08) 0 1px,transparent 1px 5px)",
    tileWidth: 20,
    tileHeight: 20,
    opacity: 0.3,
    blendMode: "soft-light",
  },
  {
    id: "clear",
    label: "Clear",
    families: ["glass"],
    backgroundImage:
      "linear-gradient(118deg,transparent 0 30%,rgba(255,255,255,.22) 32%,transparent 35% 100%),linear-gradient(118deg,transparent 0 72%,rgba(186,230,253,.10) 73%,transparent 76% 100%)",
    tileWidth: 132,
    tileHeight: 94,
    opacity: 0.24,
    blendMode: "screen",
  },
  {
    id: "smoked",
    label: "Smoked",
    families: ["glass"],
    backgroundImage:
      "linear-gradient(135deg,rgba(15,23,42,.28),transparent 48%,rgba(255,255,255,.14))",
    tileWidth: 96,
    tileHeight: 78,
    opacity: 0.34,
    blendMode: "multiply",
  },
  {
    id: "frosted",
    label: "Frosted",
    families: ["glass"],
    backgroundImage:
      "radial-gradient(ellipse at 24% 22%,rgba(255,255,255,.18),transparent 34%),repeating-linear-gradient(45deg,rgba(255,255,255,.07) 0 1px,transparent 1px 6px),repeating-linear-gradient(-45deg,rgba(30,64,82,.04) 0 1px,transparent 1px 8px)",
    tileWidth: 48,
    tileHeight: 48,
    opacity: 0.31,
    blendMode: "screen",
  },
  {
    id: "reeded",
    label: "Reeded Glass",
    families: ["glass"],
    backgroundImage:
      "repeating-linear-gradient(90deg,rgba(255,255,255,.25) 0 2px,rgba(70,120,140,.10) 2px 4px,transparent 4px 10px)",
    tileWidth: 20,
    tileHeight: 48,
    opacity: 0.34,
    blendMode: "screen",
  },
  {
    id: "fine-tint",
    label: "Fine Tint",
    families: ["glass"],
    backgroundImage:
      "linear-gradient(115deg,rgba(186,230,253,.22),transparent 38%,rgba(148,163,184,.18) 66%,transparent),repeating-linear-gradient(90deg,rgba(255,255,255,.08) 0 1px,transparent 1px 12px)",
    tileWidth: 72,
    tileHeight: 54,
    opacity: 0.32,
    blendMode: "overlay",
  },
] as const;

export const TABLE_SURFACE_MATERIAL_IDS = MATERIALS.map(
  (material) => material.id,
) as TableSurfaceMaterialId[];
export const TABLE_SURFACE_PATTERN_IDS = PATTERNS.map(
  (pattern) => pattern.id,
) as TableSurfacePatternId[];

const MATERIAL_BY_ID = new Map<
  TableSurfaceMaterialId,
  TableSurfaceMaterialDefinition
>(MATERIALS.map((material) => [material.id, material]));
const PATTERN_BY_ID = new Map<
  TableSurfacePatternId,
  TableSurfacePatternDefinition
>(PATTERNS.map((pattern) => [pattern.id, pattern]));

const LEGACY_MATERIAL_ALIASES: Readonly<
  Record<string, TableSurfaceMaterialId>
> = {
  "premium-walnut": "walnut",
  rosewood: "walnut",
  "oak-wood": "natural-oak",
  "light-wood": "ash",
  "charcoal-wood": "smoked-oak",
  "dark-wood": "dark-walnut",
  "white-marble": "carrara-marble",
  marble: "carrara-marble",
  "black-marble": "nero-marquina",
  stone: "travertine",
  "blue-glass": "smoked-glass",
  glass: "clear-glass",
  "soft-ivory": "ivory-laminate",
  "matte-black": "charcoal-laminate",
  "bronze-metal": "warm-concrete",
  "premium-gold": "calacatta-marble",
  "custom-color": "ivory-laminate",
  maple: "maple",
  mahogany: "mahogany",
  quartz: "ivory-quartz",
  soapstone: "soapstone",
  "brushed-steel-top": "steel-top",
  "steel-top": "steel-top",
  "blackened-steel": "black-metal-top",
  "metal-top": "steel-top",
  brass: "brass-top",
  bronze: "bronze-top",
};

const LEGACY_PATTERN_ALIASES: Readonly<Record<string, TableSurfacePatternId>> =
  {
    "subtle-grain": "straight-grain",
    "rich-grain": "straight-grain",
    plank: "wide-plank",
    "fine-plank": "straight-grain",
    "marble-vein": "fine-vein",
    "speckled-granite": "speckled-stone",
    "concrete-speckle": "micro-speckle",
    "glass-shine": "fine-tint",
    "soft-leather": "solid",
    woven: "fine-texture",
    plain: "solid",
  };

export function normalizeTableSurfaceMaterial(
  value: unknown,
): TableSurfaceMaterialId {
  const raw = String(value || "walnut")
    .trim()
    .toLowerCase();
  if (MATERIAL_BY_ID.has(raw as TableSurfaceMaterialId))
    return raw as TableSurfaceMaterialId;
  if (LEGACY_MATERIAL_ALIASES[raw]) return LEGACY_MATERIAL_ALIASES[raw];
  if (raw.includes("calacatta")) return "calacatta-marble";
  if (
    raw.includes("carrara") ||
    (raw.includes("white") && raw.includes("marble"))
  )
    return "carrara-marble";
  if (raw.includes("nero") || (raw.includes("black") && raw.includes("marble")))
    return "nero-marquina";
  if (raw.includes("granite")) return "black-granite";
  if (raw.includes("travertine")) return "travertine";
  if (raw.includes("slate")) return "slate";
  if (raw.includes("smoked") && raw.includes("glass")) return "smoked-glass";
  if (raw.includes("frosted") && raw.includes("glass")) return "frosted-glass";
  if (raw.includes("glass")) return "clear-glass";
  if (raw.includes("concrete") && raw.includes("charcoal"))
    return "charcoal-concrete";
  if (raw.includes("concrete")) return "warm-concrete";
  if (raw.includes("olive")) return "olive-laminate";
  if (raw.includes("taupe")) return "taupe-laminate";
  if (raw.includes("ivory")) return "ivory-laminate";
  if (raw.includes("charcoal") || raw.includes("black"))
    return "charcoal-laminate";
  if (raw.includes("smoked") && raw.includes("oak")) return "smoked-oak";
  if (raw.includes("oak")) return "natural-oak";
  if (raw.includes("dark") && raw.includes("walnut")) return "dark-walnut";
  if (raw.includes("walnut")) return "walnut";
  if (raw.includes("teak")) return "teak";
  if (raw.includes("ash")) return "ash";
  if (raw.includes("maple")) return "maple";
  if (raw.includes("mahogany")) return "mahogany";
  if (raw.includes("quartz")) return "ivory-quartz";
  if (raw.includes("soapstone")) return "soapstone";
  if (raw.includes("brass")) return "brass-top";
  if (raw.includes("bronze")) return "bronze-top";
  if (raw.includes("blackened") && raw.includes("steel")) return "black-metal-top";
  if (raw.includes("steel") || raw.includes("metal")) return "steel-top";
  return "walnut";
}

export function getTableSurfaceMaterialDefinition(value: unknown) {
  return (
    MATERIAL_BY_ID.get(normalizeTableSurfaceMaterial(value)) ??
    MATERIAL_BY_ID.get("walnut")!
  );
}

export function getTableSurfaceMaterialLabel(value: string) {
  return getTableSurfaceMaterialDefinition(value).label;
}

export function getTableSurfaceMaterialFamily(value: unknown) {
  return getTableSurfaceMaterialDefinition(value).family;
}

export type TableSurfaceMaterialCategory =
  | "wood"
  | "stone"
  | "neutral"
  | "laminate"
  | "concrete"
  | "metal"
  | "glass";

export function getTableSurfaceMaterialCategory(
  value: unknown,
): TableSurfaceMaterialCategory {
  const material = normalizeTableSurfaceMaterial(value);
  const family = getTableSurfaceMaterialFamily(material);
  if (
    family === "wood" ||
    family === "stone" ||
    family === "glass" ||
    family === "neutral"
  ) {
    return family;
  }
  if (material === "warm-concrete" || material === "charcoal-concrete") {
    return "concrete";
  }
  if (
    material === "steel-top" ||
    material === "black-metal-top" ||
    material === "brass-top" ||
    material === "bronze-top"
  ) {
    return "metal";
  }
  return "laminate";
}

export function getTableSurfaceMaterialGroupLabel(value: string) {
  const category = getTableSurfaceMaterialCategory(value);
  if (category === "wood") return "Wood";
  if (category === "stone") return "Stone";
  if (category === "neutral") return "Neutral";
  if (category === "laminate") return "Laminate";
  if (category === "concrete") return "Concrete";
  if (category === "metal") return "Metal";
  return "Glass";
}

export function getDefaultTableSurfacePatternIntensity(
  materialValue: unknown,
): number {
  const material = normalizeTableSurfaceMaterial(materialValue);
  const family = getTableSurfaceMaterialFamily(material);
  if (family === "wood") {
    return material === "ash" || material === "smoked-oak" ? 30 : 34;
  }
  if (family === "stone") {
    if (material === "black-granite" || material === "travertine") return 30;
    if (material === "slate") return 26;
    return 24;
  }
  if (family === "glass") {
    return material === "frosted-glass" ? 20 : 14;
  }
  const category = getTableSurfaceMaterialCategory(material);
  if (category === "neutral") return 0;
  if (category === "concrete") return 28;
  if (category === "metal") return 24;
  if (category === "laminate") return 16;
  return 18;
}

export function getDefaultTableSurfacePattern(
  materialValue: unknown,
): TableSurfacePatternId {
  const material = normalizeTableSurfaceMaterial(materialValue);
  const family = getTableSurfaceMaterialFamily(material);
  if (family === "wood") return "straight-grain";
  if (family === "stone") {
    if (material === "travertine") return "travertine-lines";
    if (material === "black-granite") return "speckled-stone";
    return "fine-vein";
  }
  if (family === "glass") {
    if (material === "smoked-glass") return "smoked";
    if (material === "frosted-glass") return "frosted";
    return "clear";
  }
  const category = getTableSurfaceMaterialCategory(material);
  if (category === "neutral") return "solid";
  if (category === "metal") return "brushed";
  if (category === "concrete") return "micro-speckle";
  return "solid";
}

export function getCompatibleTableSurfacePatterns(
  materialValue: unknown,
): TableSurfacePatternId[] {
  const material = normalizeTableSurfaceMaterial(materialValue);
  const family = getTableSurfaceMaterialFamily(material);
  const category = getTableSurfaceMaterialCategory(material);

  if (category === "neutral") {
    return ["solid"];
  }
  if (category === "metal") {
    return ["solid", "brushed", "ribbed", "hammered", "fine-texture"];
  }
  if (category === "concrete") {
    return ["solid", "micro-speckle", "terrazzo", "fine-texture"];
  }
  if (category === "laminate") {
    return ["solid", "fine-texture", "micro-speckle"];
  }

  return [
    "solid",
    ...PATTERNS.filter(
      (pattern) => pattern.id !== "solid" && pattern.families.includes(family),
    ).map((pattern) => pattern.id),
  ];
}

export function normalizeTableSurfacePattern(
  value: unknown,
  materialValue: unknown,
): TableSurfacePatternId {
  const raw = String(value || "auto")
    .trim()
    .toLowerCase();
  const candidate =
    raw === "auto"
      ? getDefaultTableSurfacePattern(materialValue)
      : (LEGACY_PATTERN_ALIASES[raw] ?? (raw as TableSurfacePatternId));
  const compatible = getCompatibleTableSurfacePatterns(materialValue);
  return compatible.includes(candidate)
    ? candidate
    : getDefaultTableSurfacePattern(materialValue);
}

export function getTableSurfacePatternDefinition(
  value: unknown,
  materialValue: unknown,
) {
  const normalized = normalizeTableSurfacePattern(value, materialValue);
  return (
    PATTERN_BY_ID.get(normalized) ??
    PATTERN_BY_ID.get(getDefaultTableSurfacePattern(materialValue))!
  );
}

export function getTableSurfacePatternDefinitionById(value: unknown) {
  const raw = String(value || "solid").trim().toLowerCase();
  const candidate = LEGACY_PATTERN_ALIASES[raw] ?? (raw as TableSurfacePatternId);
  return PATTERN_BY_ID.get(candidate) ?? PATTERN_BY_ID.get("solid")!;
}

export function getTableSurfacePatternLabel(value: string) {
  return PATTERN_BY_ID.get(value as TableSurfacePatternId)?.label ?? value;
}

export function getTableEdgeMaterialGradient(
  value: unknown,
  surfaceMaterial: unknown,
) {
  const normalized = String(value || "match-surface")
    .trim()
    .toLowerCase();
  if (
    normalized === "brushed-steel" ||
    normalized.includes("steel") ||
    normalized.includes("chrome")
  ) {
    return "linear-gradient(145deg,#d8e0e8 0%,#7a8795 48%,#343f4b 100%)";
  }
  if (
    normalized === "brushed-brass" ||
    normalized.includes("brass") ||
    normalized.includes("bronze") ||
    normalized.includes("gold")
  ) {
    return "linear-gradient(145deg,#e2c178 0%,#9a6b25 48%,#4b2d0c 100%)";
  }
  if (normalized === "matte-black" || normalized.includes("black")) {
    return "linear-gradient(145deg,#303844 0%,#111827 58%,#020617 100%)";
  }
  return getTableSurfaceMaterialDefinition(surfaceMaterial).visual.edge;
}

export function getTableBaseMaterialGradient(
  value: unknown,
  surfaceMaterial: unknown,
) {
  const normalized = String(value || "match-surface")
    .trim()
    .toLowerCase();
  if (
    normalized === "brushed-steel" ||
    normalized.includes("steel") ||
    normalized.includes("metal")
  ) {
    return "linear-gradient(145deg,#9aa7b5 0%,#475569 52%,#111827 100%)";
  }
  if (
    normalized === "brushed-brass" ||
    normalized.includes("brass") ||
    normalized.includes("bronze") ||
    normalized.includes("gold")
  ) {
    return "linear-gradient(145deg,#c9a85f 0%,#80551d 54%,#3b2208 100%)";
  }
  if (normalized === "matte-black" || normalized.includes("black")) {
    return "linear-gradient(145deg,#303844 0%,#111827 58%,#020617 100%)";
  }
  return getTableSurfaceMaterialDefinition(surfaceMaterial).visual.edge;
}

export function getLegacySeatingMaterialKey(value: unknown) {
  const material = normalizeTableSurfaceMaterial(value);
  const family = getTableSurfaceMaterialFamily(material);
  if (family === "wood") {
    if (material === "natural-oak" || material === "ash") return "oak-wood";
    if (material === "smoked-oak") return "charcoal-wood";
    if (material === "dark-walnut") return "dark-wood";
    return "premium-walnut";
  }
  if (family === "stone") {
    if (
      material === "carrara-marble" ||
      material === "calacatta-marble" ||
      material === "travertine"
    )
      return "white-marble";
    if (material === "nero-marquina" || material === "black-granite")
      return "black-marble";
    return "stone";
  }
  if (family === "glass")
    return material === "smoked-glass" ? "blue-glass" : "frosted-glass";
  if (material === "ivory-laminate") return "soft-ivory";
  return "matte-black";
}

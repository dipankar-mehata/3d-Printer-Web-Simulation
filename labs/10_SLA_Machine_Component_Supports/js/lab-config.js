window.LAB_CONFIG = {
  "id": "10_SLA_Machine_Component_Supports",
  "title": "Lab 10 — SLA Machine Component (Supports)",
  "printer": "sla",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "l-bracket",
  "models": [
    "l-bracket",
    "flanged-bushing",
    "stepped-shaft-housing"
  ],
  "controls": [
    "import",
    "material",
    "supports"
  ],
  "tutorialSteps": [
    {
      "title": "Choose Machine Component",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Load L-Bracket, Flanged Bushing, Stepped Shaft Housing, or import an .stl mesh."
    },
    {
      "title": "Select SLA Photopolymer Resin",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Choose Standard, PLA-Like, ABS-Like, or PETG-Like Resin. Each sets real exposure time, cure strength, and vat temperature."
    },
    {
      "title": "Toggle Inverted Supports",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Enable supports to stabilize overhangs and peel forces inside the enlarged clear resin vat."
    },
    {
      "title": "UV Cure, IPA Wash & Finish",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Watch the flashing 405 nm UV LCD mask through the clear resin, then complete IPA Wash, UV Cure, and support removal."
    }
  ]
};

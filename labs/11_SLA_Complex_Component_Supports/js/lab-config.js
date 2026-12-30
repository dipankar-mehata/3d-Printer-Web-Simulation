window.LAB_CONFIG = {
  "id": "11_SLA_Complex_Component_Supports",
  "title": "Lab 11 — SLA Complex Component (Supports)",
  "printer": "sla",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "intricate-housing",
  "models": [
    "intricate-housing",
    "lattice-part",
    "fluidic-manifold"
  ],
  "controls": [
    "import",
    "material",
    "supports"
  ],
  "tutorialSteps": [
    {
      "title": "Select Complex Mesh",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Pick Intricate Housing, Lattice Part, Fluidic Manifold, or import a custom .stl file."
    },
    {
      "title": "Choose Resin Material",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Switch between Standard, PLA-Like, ABS-Like, and PETG-Like Resins."
    },
    {
      "title": "Configure Supports",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Turn Supports ON to anchor internal geometry and delicate overhangs during upside-down peels."
    },
    {
      "title": "Print, Wash & UV Cure",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Run SLA curing, then complete IPA Wash Tank, 405 nm UV Cure Chamber, and support removal."
    }
  ]
};

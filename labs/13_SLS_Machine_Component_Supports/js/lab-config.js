window.LAB_CONFIG = {
  "id": "13_SLS_Machine_Component_Supports",
  "title": "Lab 13 — SLS Machine Component (Supports)",
  "printer": "sls",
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
      "title": "Load Machine Part",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Choose L-Bracket, Flanged Bushing, Stepped Shaft Housing, or import an .stl file."
    },
    {
      "title": "Select SLS Powder Material",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Pick PA12 Nylon, PLA-Like, ABS-Like, or PETG-Like Powder. Each sets real laser power and chamber preheat."
    },
    {
      "title": "Optional Support Toggle",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Loose powder naturally supports SLS parts, or enable supports to compare thermal anchors."
    },
    {
      "title": "Sinter & Clear Powder Dust",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Watch the one-direction non-rotating X-axis roller sweep fresh powder with dust particles as the piston drops on Z, then clear loose powder in Finish."
    }
  ]
};

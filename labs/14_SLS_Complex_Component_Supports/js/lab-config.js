window.LAB_CONFIG = {
  "id": "14_SLS_Complex_Component_Supports",
  "title": "Lab 14 — SLS Complex Component (Supports)",
  "printer": "sls",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "conformal-block",
  "models": [
    "conformal-block",
    "lattice-part",
    "interlocking-assembly"
  ],
  "controls": [
    "import",
    "material",
    "supports"
  ],
  "tutorialSteps": [
    {
      "title": "Select Complex Part",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Load Conformal Cooling Block, Lattice Part, Interlocking Assembly, or import an .stl mesh."
    },
    {
      "title": "Choose Powder Material",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Select PA12 Nylon, PLA-Like, ABS-Like, or PETG-Like Powder."
    },
    {
      "title": "Optional Supports",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Leave OFF to rely on self-supporting powder, or toggle ON for comparison."
    },
    {
      "title": "Sinter & Post-Process",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Run laser sintering, watch the single-direction non-rotating roller dust pass, and clear powder in Finish."
    }
  ]
};

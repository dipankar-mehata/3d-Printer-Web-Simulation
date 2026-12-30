window.LAB_CONFIG = {
  "id": "03_FDM_Machine_Component_Supports",
  "title": "Lab 03 — FDM Machine Component (Supports)",
  "printer": "fdm",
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
      "title": "Load Machine Part or Import STL",
      "selector": "[data-tour=\"source-tabs\"]",
      "body": "Select L-Bracket, Flanged Bushing, Stepped Shaft Housing, or import your own .stl file to slice it in real time."
    },
    {
      "title": "Select Filament Material",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Choose PLA, PETG, or ABS to configure thermal profiles and mechanical properties."
    },
    {
      "title": "Enable Support Structures",
      "selector": "[data-tour=\"supports-card\"]",
      "body": "Toggle Supports ON for overhangs above 45°. Tree branches or Linear pillars grow strictly under unsupported faces with zero model overlap."
    },
    {
      "title": "Print & Remove Supports",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Click Slice & Print to run the simulation, then click Remove Supports in the Finish view to clear them cleanly."
    }
  ]
};

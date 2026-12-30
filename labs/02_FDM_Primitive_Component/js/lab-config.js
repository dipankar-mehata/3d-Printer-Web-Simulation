window.LAB_CONFIG = {
  "id": "02_FDM_Primitive_Component",
  "title": "Lab 02 — FDM Primitive Component",
  "printer": "fdm",
  "constructionMode": false,
  "allowUnsupportedDemo": false,
  "defaultSampleId": "calibration-cube",
  "models": [
    "calibration-cube",
    "cylinder",
    "stepped-block",
    "pyramid"
  ],
  "controls": [
    "material"
  ],
  "tutorialSteps": [
    {
      "title": "Select Primitive Object",
      "selector": "[data-tour=\"model-select\"]",
      "body": "Pick Calibration Cube, Cylinder, Stepped Block, or Pyramid. Selecting any object updates the mesh and slices automatically."
    },
    {
      "title": "Choose Filament Material",
      "selector": "[data-tour=\"material-card\"]",
      "body": "Select PLA, PETG, or ABS. Each material sets nozzle/bed temperatures, fan speed, density, and tensile strength."
    },
    {
      "title": "Slice & Start FDM Print",
      "selector": "[data-tour=\"send-gcode-btn\"]",
      "body": "Click Slice & Print to load toolpaths onto the FDM printer and watch X-bed, Y-head, and pole-locked Z motion live."
    }
  ]
};

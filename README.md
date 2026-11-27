# Road Rater

Road Rater is a browser app for rating the pavement condition of every street in a municipality from drive video. It runs entirely in the browser. Project files stay on your device unless you save or send them.

## How it works

1. Pick the municipality. The app finds its boundary on the map.
2. Add your drives. Film each street with the phone capture page, then load the video and GPS here.
3. Rate each street on a 1 to 5 scale. The app suggests a rating from the distress you mark.
4. Check coverage. The app compares the drive GPS tracks with the public road list and shows the roads nobody has driven yet.
5. Review and plan. See the results and a draft paving plan for your budget.
6. Deliver the report. Download the PDF report, the Excel inventory and the package for the governing body.

## Coverage check and road data

In Pennsylvania the road list comes from PennDOT records. Local roads come from PennDOT's Pennsylvania local roads layer, with their township route number (T-number) and Liquid Fuels status. State roads come from PennDOT's RMS roadway segments. The municipal boundary comes from PennDOT's municipal boundary layer when it can be reached. OpenStreetMap is used as a cross-check: roads that are in one source but not the other are listed under Roads to confirm. A road counts as matched when about 70% or more of its length lies within about 22 m of the other source.

Outside Pennsylvania, and whenever PennDOT records can't be reached, the coverage check uses OpenStreetMap only and says so on screen.

Road data: PennDOT (Pennsylvania local roads, Pennsylvania state roads, RMS) and OpenStreetMap contributors (ODbL).

## The demo

The demo opens with a Winfield Township, Butler County sample. The road geometry is real; the ratings and drives are fictional and for illustration only.

Prepared by Hartwig Municipal Consulting.

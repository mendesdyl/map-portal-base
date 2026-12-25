// Registers every layer factory. Each source family lives in its own file and calls
// registerLayerFactory(); import it here.
export {};
import "./threddsWms";
import "./kml";
import "./arcgis";
import "./snapshotVector";
import "./xyzTime";
import "./arcgisImage";
import "./snapshotPoints";
import "./gibsWmts";

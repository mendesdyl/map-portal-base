// The scale line, right for its own direction. OpenLayers knows the size of a pixel on the ground in Web Mercator; in
// any other projection it takes the middle between the width and the height of one. In degrees a pixel at 60 degrees
// north is half as wide as it is high, and a line that lies flat would then say half as much again as there is.
import ScaleLine from "ol/control/ScaleLine";
import MapEvent from "ol/MapEvent";
import { getPointResolution, toLonLat } from "ol/proj";
import { groundPixel, metresPerUnit } from "./projection";

export class FlatScaleLine extends ScaleLine {
  override render(event: MapEvent): void {
    const { frameState } = event;
    const view = frameState?.viewState;
    if (!view || view.projection.getPointResolutionFunc()) return super.render(event);
    const { projection, resolution, center } = view;
    const [, lat = 0] = toLonLat(center, projection);
    const [width] = groundPixel(projection, resolution * metresPerUnit(projection), lat);
    // It turns this into what we want, whatever it makes of the place.
    const asked = (resolution * width) / getPointResolution(projection, resolution, center, "m");
    super.render(
      new MapEvent(event.type, event.map, { ...frameState, viewState: { ...view, resolution: asked } }),
    );
  }
}

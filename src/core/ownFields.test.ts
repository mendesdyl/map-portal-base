// A portal names its own fields once and reads them with their types. TypeScript is what fails here, not the test run.
import { expect, expectTypeOf, it } from "vitest";
import type { AppConfig, LayerConfig } from "../index";

declare module "../index" {
  interface OwnAppFields {
    testOnlyFlights?: { file: string };
  }
  interface OwnLayerFields {
    testOnlyNote?: string;
  }
}

it("a portal's own fields have their types, and other names are still mistakes", () => {
  const app: Pick<AppConfig, "title" | "testOnlyFlights"> = {
    title: "A",
    testOnlyFlights: { file: "f.json" },
  };
  const noteOf = (layer: LayerConfig) => layer.testOnlyNote;
  expectTypeOf(app.testOnlyFlights).toEqualTypeOf<{ file: string } | undefined>();
  expectTypeOf(noteOf).returns.toEqualTypeOf<string | undefined>();
  // @ts-expect-error nobody named this one
  const unknown = (layer: LayerConfig): unknown => layer.testOnlyOther;
  expect([app.testOnlyFlights?.file, unknown({ id: "a" } as LayerConfig)]).toEqual(["f.json", undefined]);
});

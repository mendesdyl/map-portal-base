#!/usr/bin/env node
// Checks a portal's config: every file against its schema, then the rules between files. Exits with 1 on any problem.
import path from "node:path";
import { parseArgs } from "node:util";
import { validate } from "./validate-config.mjs";

const HELP = `map-portal-check-config [options]

  --config <folder>       the folder with app.json (default: public/config)
  --source <schema file>  a source type that a feature brings
  --reader <name>         a live reader that a feature brings (popup.live.parser)
  --layer <schema file>   fields of the portal's own on every layer
  --app <schema file>     fields of the portal's own in app.json
  --schema <schema file>  the schema of a config file of the portal's own

All but --config can be given more than once.`;

const many = { type: "string", multiple: true, default: [] };

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: "string", default: "public/config" },
      source: many,
      reader: many,
      layer: many,
      app: many,
      schema: many,
      help: { type: "boolean" },
    },
  });
  if (values.help) return console.log(HELP);
  const { errors, advice, files } = await validate({
    configDir: path.resolve(values.config),
    sources: values.source,
    readers: values.reader,
    layerFields: values.layer,
    appFields: values.app,
    schemas: values.schema,
  });
  for (const a of advice) console.log(`Advice: ${a}`);
  if (!errors.length) return console.log(`Config OK: ${files} files`);
  console.error(`Config invalid (${errors.length} problem${errors.length === 1 ? "" : "s"}):`);
  for (const e of errors.slice(0, 200)) console.error(`  - ${e}`);
  process.exitCode = 1;
}

main().catch((e) => {
  console.error(`Config not checked: ${e.message}`);
  process.exitCode = 1;
});

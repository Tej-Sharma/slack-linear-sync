/** Makes the program people get: one small file. */
import * as NodePath from "node:path";

import { build } from "esbuild";

export const bundle = (outfile) =>
  build({
    entryPoints: [NodePath.join(import.meta.dirname, "slackLinearSync.mjs")],
    outfile,
    bundle: true,
    minify: true,
    platform: "node",
    format: "esm",
    target: "node20.12",
    legalComments: "none",
    logLevel: "warning",
  });

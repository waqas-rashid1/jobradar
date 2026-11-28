import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildBoardsJs, buildReaderJs } from "./extension-assets";

const dir = path.resolve(__dirname, "../extension");
writeFileSync(path.join(dir, "reader.js"), buildReaderJs());
writeFileSync(path.join(dir, "boards.js"), buildBoardsJs());
console.log("Wrote extension/reader.js and extension/boards.js");

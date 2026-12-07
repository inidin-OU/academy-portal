import { runFromEnvironment } from "@academy/connector-sdk";
import { peopleCsv } from "./connector";

await runFromEnvironment(peopleCsv);

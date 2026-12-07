import { runFromEnvironment } from "@academy/connector-sdk";
import { s3 } from "./connector";

await runFromEnvironment(s3);

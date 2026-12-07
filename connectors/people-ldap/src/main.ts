import { runFromEnvironment } from "@academy/connector-sdk";
import { peopleLdap } from "./connector";

await runFromEnvironment(peopleLdap);

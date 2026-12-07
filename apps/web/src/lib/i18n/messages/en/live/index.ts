// The live texts (`t("live.…")`), in parts of neighbouring sections; this index puts them together in the English
// key order, which every language's folder repeats. Live sessions: scheduling, the room and running a session.
import general from "./general";
import session from "./session";
import manage from "./manage";

export default { ...general, ...session, ...manage };

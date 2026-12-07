// The studio texts (`t("studio.…")`), in parts of neighbouring sections; this index puts them together in the
// English key order, which every language's folder repeats. The media studio: recordings, presentations and the
// video editor.
import general from "./general";
import presentations from "./presentations";
import tools from "./tools";

export default { ...general, presentations, ...tools };

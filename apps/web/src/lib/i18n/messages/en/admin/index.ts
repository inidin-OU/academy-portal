// The admin texts (`t("admin.…")`), in parts of neighbouring sections; this index puts them together in the English
// key order, which every language's folder repeats. The organisation's administration pages.
import general from "./general";
import organisation from "./organisation";
import people from "./people";
import integrations from "./integrations";
import channelsHr from "./channels-hr";
import signIn from "./sign-in";
import plan from "./plan";

export default { ...general, ...organisation, ...people, ...integrations, ...channelsHr, ...signIn, ...plan };

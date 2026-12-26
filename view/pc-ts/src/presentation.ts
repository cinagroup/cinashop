import type { Messages } from "../../common/presentation/preferences";
declare global { interface Window { haineiMessages?: Messages } }
import { reactive } from "vue";
import { browserPreferences, translator } from "../../common/presentation/preferences";
import common from "../../common/presentation/messages/common.json";
import messages from "../../common/presentation/messages/pc.json";

export const preferences = browserPreferences(reactive);
export const translate = translator(preferences.state, messages, common, typeof window !== "undefined" && window.haineiMessages || {});

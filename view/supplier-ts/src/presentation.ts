import { reactive } from "vue";
import { browserPreferences, translator } from "../../common/presentation/preferences";
import common from "../../common/presentation/messages/common.json";
import messages from "../../common/presentation/messages/supplier.json";

export const preferences = browserPreferences(reactive);
export const translate = translator(preferences.state, messages, common);

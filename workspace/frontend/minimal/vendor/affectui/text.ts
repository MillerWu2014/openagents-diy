import { getLanguage, translate } from "../../language";
export function affectText(source: string, values?: Record<string, unknown>) {
  return translate(source, getLanguage(), values);
}

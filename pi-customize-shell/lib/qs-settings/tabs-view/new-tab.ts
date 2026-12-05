/** T4's wizard hook: replace this component without changing tab/form routing.
 * Set insideField while its textbox owns input, to suspend global tab keys.
 */
export const NEW_TAB_PLACEHOLDER = "New tab wizard — coming next";
export function createNewTabView() {
 return {
  insideField: false,
  render(_width: number, _height: number, theme: { fg(role: any, text: string): string }): string[] {
   return [theme.fg("muted", NEW_TAB_PLACEHOLDER), "", theme.fg("dim", "Tab/Shift+Tab or ←→ tabs · Esc close")];
  },
  handleInput(_data: string): void {},
  invalidate(): void {},
 };
}

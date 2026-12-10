import { app, dialog, type BrowserWindow } from "electron";
import { getEffectiveDialogLocale, resolveDialogLocale } from "../../../dialog-locale";

export function installTaskFileUnloadGuard(window: BrowserWindow): void {
  // Renderer-local file drafts register beforeunload while dirty. Electron
  // requires this event to offer an explicit decision rather than silently
  // blocking window close or reload.
  window.webContents.on("will-prevent-unload", (event) => {
    const locale = resolveDialogLocale(getEffectiveDialogLocale(() => app.getLocale()));
    const copy = {
      en: ["Discard unsaved file changes?", "Cancel", "Discard"],
      "zh-Hans": ["放弃未保存的文件修改？", "取消", "放弃"],
      "zh-Hant": ["放棄未儲存的檔案修改？", "取消", "放棄"],
      ja: ["保存していないファイルの変更を破棄しますか？", "キャンセル", "破棄"],
      ko: ["저장하지 않은 파일 변경 사항을 버릴까요?", "취소", "버리기"],
      fr: ["Abandonner les modifications de fichiers non enregistrées ?", "Annuler", "Abandonner"],
      es: ["¿Descartar cambios de archivo sin guardar?", "Cancelar", "Descartar"],
      ru: ["Отменить несохранённые изменения файлов?", "Отмена", "Отменить изменения"],
      "pt-BR": ["Descartar alterações de arquivos não salvas?", "Cancelar", "Descartar"],
    }[locale];
    const result = dialog.showMessageBoxSync(window, { type: "warning", message: copy[0]!, buttons: [copy[1]!, copy[2]!], defaultId: 0, cancelId: 0 });
    if (result === 1) event.preventDefault();
  });
}

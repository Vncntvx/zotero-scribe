interface DirectoryPicker {
  init: (window: Window, title: string, mode: number) => void;
  open: (callback: (result: number) => void) => void;
  modeGetFolder: number;
  returnOK: number;
  file?: { path: string };
}

export function chooseDirectory(
  win: Window,
  title = "Choose directory",
): Promise<string | undefined> {
  const global = globalThis as unknown as {
    Cc: Record<string, { createInstance: (iface: unknown) => unknown }>;
    Ci: {
      nsIFilePicker: {
        modeGetFolder: number;
        returnOK: number;
      };
    };
  };
  const picker = global.Cc["@mozilla.org/filepicker;1"].createInstance(
    global.Ci.nsIFilePicker,
  ) as DirectoryPicker;
  picker.modeGetFolder = global.Ci.nsIFilePicker.modeGetFolder;
  picker.returnOK = global.Ci.nsIFilePicker.returnOK;
  picker.init(win, title, picker.modeGetFolder);
  return new Promise((resolve) => {
    picker.open((result: number) => {
      resolve(result === picker.returnOK ? picker.file?.path : undefined);
    });
  });
}

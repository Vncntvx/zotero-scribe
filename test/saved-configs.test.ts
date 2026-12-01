import { assert } from "chai";
import { config } from "../package.json";
import {
  applySavedConfig,
  deleteSavedConfig,
  readSavedConfigs,
  saveCurrentConfig,
} from "../src/config/SavedConfigs";

const PREF_PREFIX = config.prefsPrefix;

describe("saved configurations", function () {
  afterEach(function () {
    Zotero.Prefs.clear(`${PREF_PREFIX}.savedSettings`, true);
  });

  it("captures, applies and deletes a named configuration", function () {
    Zotero.Prefs.set(`${PREF_PREFIX}.api`, "https://first.example/v1", true);
    Zotero.Prefs.set(`${PREF_PREFIX}.model`, "model-a", true);
    const entry = saveCurrentConfig("First");
    assert.equal(readSavedConfigs().length, 1);
    assert.equal(entry.name, "First");
    assert.equal(entry.values.model, "model-a");

    Zotero.Prefs.set(`${PREF_PREFIX}.api`, "https://second.example/v1", true);
    Zotero.Prefs.set(`${PREF_PREFIX}.model`, "model-b", true);
    const applied = applySavedConfig(entry.id);
    assert.isOk(applied);
    assert.equal(
      Zotero.Prefs.get(`${PREF_PREFIX}.api`, true),
      "https://first.example/v1",
    );
    assert.equal(Zotero.Prefs.get(`${PREF_PREFIX}.model`, true), "model-a");
    assert.isTrue(deleteSavedConfig(entry.id));
    assert.equal(readSavedConfigs().length, 0);
  });
});

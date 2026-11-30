import { assert } from "chai";
import { WebPageService } from "../src/web/WebPageService";

const web = new WebPageService();

async function rejects(url: string): Promise<void> {
  let rejected = false;
  try {
    await web.fetch(url);
  } catch {
    rejected = true;
  }
  assert.isTrue(rejected, `URL should be rejected: ${url}`);
}

describe("WebPageService", function () {
  it("rejects non-HTTPS, loopback and private URLs", async function () {
    await rejects("http://example.com/");
    await rejects("https://127.0.0.1/");
    await rejects("https://10.1.2.3/");
    await rejects("https://192.168.1.1/");
    await rejects("https://169.254.169.254/");
    await rejects("https://[::1]/");
    await rejects("https://[fd00::1]/");
    await rejects("https://[fe80::1]/");
    await rejects("https://[2001:db8::1]/");
  });
});

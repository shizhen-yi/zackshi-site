import {test} from "@playwright/test";
import {captureSecretRegression, SECRET_VIEWPORTS} from "./secret-regression.capture";

for(const viewport of SECRET_VIEWPORTS) {
  test(`${viewport.name} selected-secret evidence`, async ({page}, testInfo) => {
    test.skip(process.env.RUN_SECRET_CAPTURE !== "1", "opt-in GPU evidence capture");
    test.setTimeout(60_000);
    const result=await captureSecretRegression(page,`${testInfo.outputDir}/${viewport.name}`,viewport);
    console.log(JSON.stringify(result));
  });
}

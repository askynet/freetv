/*
 * freeTV ad settings — edit this file only.
 *
 * A small banner appears at the bottom of the video after the viewer has
 * watched for 2–3 minutes (real playing time, counted across channel switches),
 * then comes back every `repeatEverySec`.
 *
 * Banners come from Google through the IMA SDK as "non-linear overlay" video ads.
 * This is Google's policy-compliant way to show a banner on top of video.
 * Plain AdSense display units are NOT allowed to float over video.
 *
 * Going live:
 *   1. Create a Google Ad Manager account (https://admanager.google.com) and get
 *      approved. With an AdSense account you can link it to Ad Manager.
 *   2. Create a video ad unit, then generate a VAST tag for it in Ad Manager
 *      (Inventory → Ad units → Tags → Video, size e.g. 480x70 non-linear).
 *   3. Paste that tag into google.adTagUrl below.
 *   4. Put your publisher ID in ads.txt at the root of your site.
 *
 * Testing: open the app with ?adtest in the URL (e.g. http://localhost:8080/?adtest)
 * to get the first banner after 5 seconds instead of 2–3 minutes.
 */
window.FREETV_ADS = {
  enabled: true,

  firstAfterSec: [120, 180],  // first banner at a random point in this range of watch time
  repeatEverySec: 600,        // then again every 10 minutes of watching (0 = once per session)
  showForSec: 30,             // banner closes itself after 30 seconds

  provider: 'google',         // 'google' or 'house'

  google: {
    // Google's public TEST tag (a sample 480×70 overlay). Replace with your own Ad Manager tag.
    adTagUrl: 'https://pubads.g.doubleclick.net/gampad/ads?sz=480x70&iu=/124319096/external/single_ad_samples&ciu_szs=300x250&impl=s&gdfp_req=1&env=vp&output=vast&unviewed_position_start=1&cust_params=deployment%3Ddevsite%26sample_ct%3Dnonlinear&correlator=',
  },

  // When Google has no ad to fill the slot (or an ad blocker stops it), show one of these instead.
  // Set to false to show nothing in that case.
  fallbackToHouse: true,
  house: [
    { title: 'Advertise on freeTV', text: 'Reach viewers in 180+ countries. Your brand here.' },
    { title: 'Enjoying freeTV?', text: 'Press ☆ to save channels to your favorites.' },
  ],
};

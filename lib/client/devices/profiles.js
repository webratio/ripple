/*
 *
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 *
 */
function profile(id, name, model, manufacturer, osName, osVersion, userAgent, width, height, dpr, ppi) {
    return {
        id: id,
        name: name,
        model: model,
        manufacturer: manufacturer,
        osName: osName,
        osVersion: osVersion,
        uuid: id,
        userAgent: userAgent,
        platforms: ["web", "cordova"],
        screen: {width: width, height: height},
        viewPort: {
            portrait: {width: width, height: height, paddingTop: 0, paddingLeft: 0},
            landscape: {width: height, height: width, paddingTop: 0, paddingLeft: 0}
        },
        ppi: ppi,
        mediaQueryEmulation: {"-webkit-device-pixel-ratio": dpr}
    };
}

function apple(id, name, hardware, version, width, height, dpr, ppi) {
    var type = hardware === "iPad" ? "iPad; CPU OS " : "iPhone; CPU iPhone OS ",
        userAgent = "Mozilla/5.0 (" + type + version + "_0 like Mac OS X) " +
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/" + version + ".0 Mobile/15E148 Safari/604.1";
    return profile(id, name, name, "Apple", "iOS", version, userAgent, width, height, dpr, ppi);
}

function android(id, name, model, manufacturer, version, isTablet, width, height, dpr, ppi) {
    var userAgent = "Mozilla/5.0 (Linux; Android " + version + "; " + model + ") " +
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0" +
        (isTablet ? "" : " Mobile") + " Safari/537.36";
    return profile(id, name, model, manufacturer, "Android", version, userAgent, width, height, dpr, ppi);
}

module.exports = [
    apple("iPhoneSE1", "iPhone SE (1ª gen.)", "iPhone", "15", 640, 1136, 2, 326),
    apple("iPhone13Mini", "iPhone 13 mini", "iPhone", "15", 1125, 2436, 3, 476),
    apple("iPhone17e", "iPhone 17e", "iPhone", "26", 1170, 2532, 3, 460),
    apple("iPhone18Pro", "iPhone 18 Pro", "iPhone", "27", 1206, 2622, 3, 460),
    apple("iPhone11", "iPhone 11", "iPhone", "15", 828, 1792, 2, 326),
    apple("iPhone18ProMax", "iPhone 18 Pro Max", "iPhone", "27", 1320, 2868, 3, 460),
    apple("iPadAir2", "iPad Air 2", "iPad", "15", 1536, 2048, 2, 264),
    apple("iPadA16", "iPad 11″ (A16)", "iPad", "18", 1640, 2360, 2, 264),
    apple("iPadAir13M4", "iPad Air 13″ (M4)", "iPad", "26", 2048, 2732, 2, 264),
    android("SamsungGalaxyS24Ultra", "Samsung Galaxy S24 Ultra", "SM-S928B", "Samsung", "14", false, 1080, 2340, 2.8125, 505),
    // Ripple floors the scaled geometry. These emulation dimensions give 412 by 915 CSS pixels at 2.625x.
    android("GooglePixel8", "Google Pixel 8", "Pixel 8", "Google", "14", false, 1082, 2402, 2.625, 428),
    android("SamsungGalaxyTabS11", "Samsung Galaxy Tab S11 11″", "SM-X730", "Samsung", "16", true, 1600, 2560, 2, 274),
    // The last matching profile is Ripple's default when a saved profile is absent.
    android("SamsungGalaxyS21", "Samsung Galaxy S21", "SM-G991B", "Samsung", "15", false, 1080, 2400, 3, 421)
];

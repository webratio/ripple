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

describe("Cordova splashscreen bridge", function () {
    var splash,
        ui = ripple('ui');

    beforeEach(function () {
        spyOn(ripple('emulatorBridge'), "window").andReturn(window);
        spyOn(ripple('widgetConfig'), "getPreference").andReturn(false);
        splash = ripple('platform/cordova/3.0.0/bridge/splashscreen');
        spyOn(ui, "showOverlay");
        spyOn(ui, "hideOverlay");
    });

    it("shows the overlay on show", function () {
        splash.show();
        expect(ui.showOverlay).toHaveBeenCalledWith('splashscreen');
    });

    it("hides the overlay on hide", function () {
        splash.hide();
        expect(ui.hideOverlay).toHaveBeenCalledWith('splashscreen');
    });

    it("lets an iOS app hide the overlay when Cordova omits the splash screen plugin", function () {
        var win = { navigator: {} },
            define = jasmine.createSpy("define");

        define.remove = jasmine.createSpy("remove");
        spyOn(ripple('devices'), "getCurrentDevice").andReturn({ osName: "iOS" });
        spyOn(ripple('platform/cordova/2.0.0/bridge'), "add");
        ripple('platform/cordova/3.0.0/spec').initialize(win);
        win.cordova = { define: define };

        splash.show();
        expect(ui.hideOverlay).not.toHaveBeenCalled();
        win.navigator.splashscreen.hide();
        expect(ui.hideOverlay).toHaveBeenCalledWith('splashscreen');
    });
});

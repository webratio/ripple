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
describe("Cordova Camera bridge", function () {
    var camera,
        _camera,
        event,
        s,
        e,
        captureSpy,
        originalRequestFileSystem,
        originalImageCounter,
        _file = ['whimsicaluri', { type: 'image/jpeg' }];

    describe("on takePicture", function () {
        beforeEach(function () {
            spyOn(document, "getElementById").andReturn({
                addEventListener: jasmine.createSpy("addEventListener")
            });

            camera = ripple('ui/plugins/camera');
            _camera = ripple('platform/cordova/2.0.0/bridge/camera');
            event = ripple('event');
            s = jasmine.createSpy("success");
            e = jasmine.createSpy("error");
            captureSpy = jasmine.createSpy("captured-image");
            event.once("captured-image", captureSpy);
            spyOn(camera, "show");
            originalRequestFileSystem = window.webkitRequestFileSystem;
            originalImageCounter = window.localStorage.getItem("tempImageCounter");
        });

        afterEach(function () {
            window.webkitRequestFileSystem = originalRequestFileSystem;
            if (originalImageCounter === null) {
                window.localStorage.removeItem("tempImageCounter");
            } else {
                window.localStorage.setItem("tempImageCounter", originalImageCounter);
            }
        });

        xit("can be called with no args", function () {
            expect(_camera.takePicture).not.toThrow();
            expect(camera.show).toHaveBeenCalled();
            expect(function () {
                event.trigger("captured-image", _file, true);
            }).not.toThrow();
            expect(captureSpy).toHaveBeenCalled();
        });

        it("returns a file path for the plugin's default FILE_URI destination", function () {
            var writer = {
                write: jasmine.createSpy("write").andCallFake(function () {
                    writer.onwriteend();
                })
            };
            window.localStorage.removeItem("tempImageCounter");
            window.webkitRequestFileSystem = jasmine.createSpy("webkitRequestFileSystem").andCallFake(function (type, size, callback) {
                callback({root: {getFile: function (path, options, onFile) {
                    expect(path).toEqual("image1.jpeg");
                    expect(options).toEqual({create: true});
                    onFile({createWriter: function (onWriter) { onWriter(writer); }});
                }}});
            });
            _camera.takePicture(s, null, [50, 1, 1, -1, -1, 0, 0, false, false, false, null, 0]);
            expect(camera.show).toHaveBeenCalled();
            event.trigger("captured-image", _file, true);
            expect(captureSpy).toHaveBeenCalled();
            expect(writer.write).toHaveBeenCalledWith(_file[1]);
            expect(s).toHaveBeenCalledWith("image1.jpeg");
            expect(window.localStorage.getItem("tempImageCounter")).toEqual("1");
        });

        it("returns the captured URL when DATA_URL is requested", function () {
            _camera.takePicture(s, e, [50, 0, 1, -1, -1, 0, 0, false, false, false, null, 0]);
            expect(camera.show).toHaveBeenCalled();
            event.trigger("captured-image", _file, true);
            expect(captureSpy).toHaveBeenCalled();
            expect(s).toHaveBeenCalled();
            expect(s.mostRecentCall.args[0]).toEqual(_file[0]);
            expect(e).not.toHaveBeenCalled();
        });

    });
});

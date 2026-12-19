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
var event = ripple('event');

function _getNotifications() {
    var win = ripple('emulatorBridge').window(),
        mvc = win && win.wr && win.wr.mvc,
        point = mvc && mvc.mgmt && mvc.mgmt.NotificationPoint;

    return point && typeof point.getAll === "function" ? point.getAll() || [] : [];
}

function _findNotification(notifications, name) {
    return notifications.find(function (notification) {
        return notification._name === name;
    });
}

function _loadValues(name) {
    try {
        return JSON.parse(localStorage.getItem(name)) || {};
    }
    catch (e) {
        return {};
    }
}

function _renderFields(container, notification) {
    container.textContent = "";
    container.hidden = !notification;
    if (!notification) {
        return;
    }

    var stored = _loadValues(notification._name),
        extra = notification.getParameterNames().filter(function (name) {
            return name !== "TITLE" && name !== "MESSAGE";
        });

    ["TITLE", "MESSAGE"].concat(extra).forEach(function (name) {
        var label = document.createElement("label"),
            control = document.createElement(name === "TITLE" ? "input" : "textarea");

        label.textContent = name === "TITLE" ? "Title" : (name === "MESSAGE" ? "Message" : name);
        control.name = name;
        control.id = "notification-parameters-" +
            (name === "TITLE" || name === "MESSAGE" ? name.toLowerCase() : name.replace(/ /g, "_"));
        if (name === "TITLE") {
            control.type = "text";
        }
        else {
            control.rows = name === "MESSAGE" ? 2 : 1;
        }
        control.value = stored[name] || "";
        label.appendChild(control);
        container.appendChild(label);
    });
}

module.exports = {
    panel: {
        domId: "push-container",
        collapsed: true,
        pane: "right"
    },
    initialize: function () {
        var select = document.getElementById("notifications-select"),
            fields = document.getElementById("push-parameters-input"),
            send = document.getElementById("push-send");

        function selectNotification(notification) {
            send.disabled = !notification;
            _renderFields(fields, notification);
        }

        function refresh() {
            var name = select.value,
                notifications = _getNotifications().slice().sort(function (a, b) {
                    return a._name.localeCompare(b._name, undefined, {sensitivity: "base"});
                });

            if (select.options.length === notifications.length + 1 &&
                    notifications.every(function (notification, i) {
                        return select.options[i + 1].value === notification._name;
                    })) {
                return;
            }

            select.textContent = "";
            select.disabled = !notifications.length;
            select.add(new Option(notifications.length ? "Choose a notification" : "No notifications configured", ""));
            notifications.forEach(function (notification) {
                select.add(new Option(notification._name, notification._name));
            });
            if (_findNotification(notifications, name)) {
                select.value = name;
            }
            else {
                selectNotification(null);
            }
        }

        event.on("TinyHipposLoaded", function () {
            select.value = "";
            selectNotification(null);
            refresh();
        });

        event.on("ApplicationState", function (panel) {
            if (panel && panel[0].id === "push-container" && panel.hasClass("ui-box-open")) {
                refresh();
            }
        });

        jQuery("#push-container").bind("mouseenter focusin", refresh);
        select.addEventListener("change", function () {
            selectNotification(_findNotification(_getNotifications(), select.value));
        });

        send.addEventListener("click", function () {
            var notification = _findNotification(_getNotifications(), select.value),
                parameters = {},
                values = {};

            if (!notification) {
                refresh();
                selectNotification(null);
                return;
            }

            Array.prototype.forEach.call(fields.querySelectorAll("input, textarea"), function (control) {
                values[control.name] = control.value;
                if (control.name !== "TITLE" && control.name !== "MESSAGE") {
                    parameters[control.name] = control.value;
                }
            });
            if (localStorage.getItem(notification._name) === null) {
                localStorage.setItem(notification._name, JSON.stringify(values));
            }
            notification.sendNotification(values.TITLE, values.MESSAGE, parameters);
        });

        refresh();
    }
};

sap.ui.define([
    "sap/ui/core/format/DateFormat"
], function (DateFormat) {
    "use strict";

    return {
        formatDateTime: function (sDateStr) {
            if (!sDateStr) {
                return "";
            }
            
            // Convert the string to a JavaScript Date object
            var oDate = new Date(sDateStr);
            
            // Create a UI5 DateFormat instance with your specific pattern
            var oDateFormat = DateFormat.getDateTimeInstance({
                pattern: "dd/MM/yyyy hh:mm a" // e.g., 22/04/2022 02:00 PM
            });
            
            return oDateFormat.format(oDate);
        }
    };
});
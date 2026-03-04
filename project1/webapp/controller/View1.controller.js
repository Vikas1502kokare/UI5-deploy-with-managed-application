sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/m/Column",
    "sap/m/Label",
    "sap/m/Text",
    "sap/m/ColumnListItem",
    "sap/ui/core/Fragment",
    "../model/formatter"
], function (
    Controller,
    JSONModel,
    MessageToast,
    MessageBox,
    Column,
    Label,
    Text,
    ColumnListItem,
    Fragment,
    formatter
) {
    "use strict";

    return Controller.extend("project1.controller.View1", {
        formatter: formatter,

        onInit: function () {
            // UI State Model (Separate from OData Backend Data)
            var oViewModel = new JSONModel({
                activeTab: "dashboard",
                selectedProjectId: null,
                selectedTemplateId: null,
                templateEditing: false,

                projectTimeline: {
                    startStr: "",
                    endStr: "",
                    totalHours: 0,
                    startObj: new Date()
                },
                timelineRows: [],
                resourceAllocation: [],
                dashboard: {
                    tasksTodayCount: 0
                }
            });
            this.getView().setModel(oViewModel, "ui");
        },

        onTabSelect: function (oEvent) {
            var sKey = oEvent.getParameter("key");
            this.getView().getModel("ui").setProperty("/activeTab", sKey);
            if (sKey === "timeline") {
                var oCal = this.byId("projectTimelineCalendar");
                if (oCal) oCal.invalidate();
            }
            //  var oSelect = this.byId("templateSelect");
            //      oSelect.setSelectedKey("99999999-9999-9999-9999-999999999991"); 
        },

        // ==========================================
        // Project Context Binding
        // ==========================================

        onProjectChange: function (oEvent) {
            var oSelectedItem = oEvent.getParameter("selectedItem");
            if (!oSelectedItem) return;
            
            var sProjectId = oSelectedItem.getKey();
            this.getView().getModel("ui").setProperty("/selectedProjectId", sProjectId);

            // Bind WBS table to the selected project's tasks
            var oTable = this.byId("wbsTable");
            oTable.bindElement({
                path: "/Projects(" + sProjectId + ")"
            });

            // Re-calculate UI computed state when data updates
            var oBinding = oTable.getBinding("items");
            if (oBinding) {
                oBinding.attachEvent("change", this._updateComputedState, this);
            }
        },

        // Save explicit batch changes
        onSaveOData: function () {
            this.getView().getModel().submitBatch("scheduleGroup").then(function () {
                MessageToast.show("Schedule saved to backend successfully.");
            });
        },

        onTaskDataChange: function () {
            // Recalculate locally, but wait for onSaveOData to send to backend
            this.forceCalculate();
        },

        // ==========================================
        // Task Operations (OData V4 Contexts)
        // ==========================================

        addNewTask: function () {
            var oTable = this.byId("wbsTable");
            var oBinding = oTable.getBinding("items");
            var aContexts = oBinding.getCurrentContexts();
            var startDate = this.getDefaultStartDate();

            // Create a new entity in the OData V4 list binding
            var oContext = oBinding.create({
                wbs: "X." + (aContexts.length + 1),
                name: "New Task",
                phase: "General",
                duration: 8,
                priority: "Medium",
                startDate: startDate,
                endDate: this.addWorkingHours(startDate, 8),
                predecessorsRaw: "",
                progress: 0
            });

            this.forceCalculate();
        },

        removeTask: function (oEvent) {
            var oContext = oEvent.getSource().getBindingContext();
            if (!oContext) return;

            MessageBox.confirm("Are you sure you want to delete this task?", {
                onClose: function (sAction) {
                    if (sAction === MessageBox.Action.OK) {
                        oContext.delete().then(function () {
                            MessageToast.show("Task deleted.");
                        });
                    }
                }
            });
        },

        // ==========================================
        // Template Management
        // ==========================================

        onTemplateSelect: function (oEvent) {
            var oContext = oEvent.getParameter("listItem").getBindingContext();
            var sTemplateId = oContext.getProperty("ID");
            this.getView().getModel("ui").setProperty("/selectedTemplateId", sTemplateId);

            // Element bind the template table
            this.byId("templateTasksTable").bindElement({
                path: "/Templates(" + sTemplateId + ")"
            });
        },

        toggleTemplateEdit: function () {
            var oUIModel = this.getView().getModel("ui");
            oUIModel.setProperty("/templateEditing", !oUIModel.getProperty("/templateEditing"));
        },

        addTemplateTask: function () {
            var oBinding = this.byId("templateTasksTable").getBinding("items");
            var count = oBinding.getCurrentContexts().length + 1;
            oBinding.create({
                wbs: count + ".1",
                phase: "New Phase",
                name: "Template Task",
                duration: 8,
                predecessorsRaw: ""
            });
        },

        removeTemplateTask: function (oEvent) {
            var oContext = oEvent.getSource().getBindingContext();
            oContext.delete();
        },

        // onTabSelect:function() {
        //   this.loadTemplate();
        // },

        onSaveTemplateOData: function() {
            this.getView().getModel().submitBatch("templateGroup").then(function () {
                MessageToast.show("Template saved successfully.");
            });
            this.toggleTemplateEdit();
        },

        loadTemplate: function (oEvent) {
            var oSelectedItem = oEvent.getParameter("selectedItem");
            if (!oSelectedItem) return; // Guard clause

            var sTemplateId = oSelectedItem.getKey();
            
            if (sTemplateId) {
                this._applyTemplateToProject(sTemplateId);
                
                // Reset the Template Dropdown back to empty so you can select another one later
                oEvent.getSource().setSelectedKey(null); 
            }
        },

        _applyTemplateToProject: function (sTemplateId) {
            var oModel = this.getView().getModel();
            
            // 1. Get the Project ID DIRECTLY from the dropdown control to prevent the "null" warning
            var oProjectSelect = this.byId("projectSelect");
            var sProjectId = oProjectSelect ? oProjectSelect.getSelectedKey() : null;

            if (!sProjectId) {
                sap.m.MessageBox.warning("Please ensure a project is selected in the top left dropdown.");
                return;
            }

            // Show a loading spinner so the UI doesn't freeze
            sap.ui.core.BusyIndicator.show(0);

            // 2. Ensure the Work Breakdown Structure table is bound to the currently visible project
            var oWbsTable = this.byId("wbsTable");
            oWbsTable.bindElement({ path: "/Projects(" + sProjectId + ")" });
            var oWbsBinding = oWbsTable.getBinding("items");

            var baseStart = this.getDefaultStartDate();
            var that = this;

            // 3. Fetch the tasks from the template you just selected
            var oTemplateBinding = oModel.bindList("/Templates(" + sTemplateId + ")/tasks");
            
            oTemplateBinding.requestContexts(0, 100).then(function (aTemplateContexts) {
                if (!aTemplateContexts || aTemplateContexts.length === 0) {
                    sap.ui.core.BusyIndicator.hide();
                    sap.m.MessageToast.show("This template has no tasks to apply.");
                    return;
                }

                // 4. Fetch the tasks that are currently sitting in your WBS table
                oWbsBinding.requestContexts(0, 500).then(function (aCurrentTasks) {
                    
                    // 5. DELETE all current tasks in the WBS table so we start with a clean slate
                    aCurrentTasks.forEach(function(ctx) {
                        ctx.delete();
                    });

                    // 6. CREATE the new tasks by copying the data exactly from the template
                    aTemplateContexts.forEach(function (ctx) {
                        var duration = ctx.getProperty("duration") || 8; 
                        
                        oWbsBinding.create({
                            wbs: ctx.getProperty("wbs") || "",
                            phase: ctx.getProperty("phase") || "General",
                            name: ctx.getProperty("name") || "Template Task",
                            duration: duration,
                            startDate: baseStart,
                            endDate: that.addWorkingHours(baseStart, duration),
                            priority: ctx.getProperty("priority") || "Medium",
                            predecessorsRaw: ctx.getProperty("predecessorsRaw") || "",
                            progress: 0
                        });
                    });

                    // 7. Recalculate the timeline dates based on the fresh data
                    that.forceCalculate();
                    
                    sap.ui.core.BusyIndicator.hide();
                    sap.m.MessageToast.show("Template applied! Switch to the WBS tab and click 'Save Changes'.");
                    
                }).catch(function (err) {
                    sap.ui.core.BusyIndicator.hide();
                    sap.m.MessageBox.error("Failed to load current project tasks: " + err.message);
                });

            }).catch(function (err) {
                sap.ui.core.BusyIndicator.hide();
                sap.m.MessageBox.error("Failed to load template tasks: " + err.message);
            });
        },
        // ==========================================
        // Core Logic: Computed Data & Scheduling
        // ==========================================

        forceCalculate: function () {
            this.calculateSchedule();
            this._updateComputedState();
        },

        calculateSchedule: function () {
            var oTable = this.byId("wbsTable");
            var oBinding = oTable.getBinding("items");
            if (!oBinding) return;

            var aContexts = oBinding.getCurrentContexts();
            if (!aContexts || aContexts.length === 0) return;

            var changed = true;
            var iterations = 0;
            var MAX_ITERATIONS = aContexts.length + 5;

            // Extract context data to work with safely
            var aTasksData = aContexts.map(function(ctx) {
                return {
                    context: ctx,
                    wbs: ctx.getProperty("wbs"),
                    startDate: ctx.getProperty("startDate"),
                    endDate: ctx.getProperty("endDate"),
                    duration: ctx.getProperty("duration") || 1,
                    predecessorsRaw: ctx.getProperty("predecessorsRaw")
                };
            });

            while (changed && iterations < MAX_ITERATIONS) {
                changed = false;
                iterations++;

                for (var i = 0; i < aTasksData.length; i++) {
                    var task = aTasksData[i];
                    if (!task.startDate) continue;

                    var baseStart = new Date(task.startDate);
                    this.snapToWorkingHours(baseStart);
                    var newStartDate = this.toLocalISOString(baseStart);

                    if (task.predecessorsRaw) {
                        var maxPredEndDate = new Date(-8640000000000000);
                        var preds = task.predecessorsRaw.split(",").map(function(s) { return s.trim(); });

                        preds.forEach(function (predWbs) {
                            if (!predWbs) return;
                            var predTask = aTasksData.find(function(t) { return t.wbs === predWbs; });
                            if (predTask && predTask.endDate) {
                                var predEnd = new Date(predTask.endDate);
                                if (predEnd > maxPredEndDate) maxPredEndDate = predEnd;
                            }
                        });

                        if (maxPredEndDate.getTime() !== -8640000000000000) {
                            var calculatedStart = new Date(maxPredEndDate);
                            this.snapToWorkingHours(calculatedStart);
                            var calculatedStartStr = this.toLocalISOString(calculatedStart);

                            if (calculatedStartStr !== task.startDate) {
                                newStartDate = calculatedStartStr;
                                changed = true;
                            }
                        }
                    }

                    if (newStartDate) {
                        var expectedEndDate = this.addWorkingHours(newStartDate, parseInt(task.duration, 10));
                        if (expectedEndDate !== task.endDate || newStartDate !== task.startDate) {
                            task.startDate = newStartDate;
                            task.endDate = expectedEndDate;
                            changed = true;
                            // Immediately update OData Context
                            task.context.setProperty("startDate", newStartDate);
                            task.context.setProperty("endDate", expectedEndDate);
                        }
                    }
                }
            }
        },

        _updateComputedState: function () {
    var oTable = this.byId("wbsTable");
    var oBinding = oTable.getBinding("items");
    var oUIModel = this.getView().getModel("ui");
    var that = this; // Save reference to controller context

    // 1. Guard Clause: Make sure the binding exists AND is resolved before requesting contexts
    if (!oBinding || !oBinding.isResolved()) {
        oUIModel.setProperty("/projectTimeline", { startStr: "", endStr: "", totalHours: 0, startObj: new Date() });
        oUIModel.setProperty("/timelineRows", []);
        if (this._buildResourceTableGrid) {
            this._buildResourceTableGrid([]);
        }
        return; // Exit safely
    }

    // Use requestContexts() to WAIT for the OData call to finish fetching data
    oBinding.requestContexts(0, 500).then(function (aContexts) {
        if (!aContexts || aContexts.length === 0) {
            oUIModel.setProperty("/projectTimeline", { startStr: "", endStr: "", totalHours: 0, startObj: new Date() });
            oUIModel.setProperty("/timelineRows", []);
            that._buildResourceTableGrid([]);
            return;
        }

        var minDate = new Date(8640000000000000);
        var maxDate = new Date(-8640000000000000);
        var oPhasesMap = {};
        var aTasks = [];
        var bHasValidDates = false;

        aContexts.forEach(function (ctx) {
            var startStr = ctx.getProperty("startDate");
            var endStr = ctx.getProperty("endDate");
            
            // Skip if the properties are somehow still missing
            if (!startStr || !endStr) return;

            bHasValidDates = true;
            var start = new Date(startStr);
            var end = new Date(endStr);
            var phase = ctx.getProperty("phase") || "General";
            var name = ctx.getProperty("name") || "Unnamed Task";
            var duration = ctx.getProperty("duration") || 0;
            var resourceId = ctx.getProperty("resourceId");

            if (start < minDate) minDate = start;
            if (end > maxDate) maxDate = end;

            if (!oPhasesMap[phase]) {
                oPhasesMap[phase] = { phaseName: phase, appointments: [] };
            }

            aTasks.push({
                startDate: startStr,
                endDate: endStr,
                resourceId: resourceId
            });

            oPhasesMap[phase].appointments.push({
                title: name,
                start: start,
                end: end,
                duration: duration,
                resourceName: "Assigned" // Can be expanded manually if needed
            });
        });

        // If no valid tasks with dates were found, clear the timeline
        if (!bHasValidDates) {
            oUIModel.setProperty("/timelineRows", []);
            that._buildResourceTableGrid([]);
            return;
        }

        oUIModel.setProperty("/timelineRows", Object.values(oPhasesMap));

        if (minDate.getTime() !== 8640000000000000) {
            var diffTimeMs = Math.abs(maxDate.getTime() - minDate.getTime());
            var totalHours = Math.ceil(diffTimeMs / (1000 * 60 * 60));

            oUIModel.setProperty("/projectTimeline", {
                startStr: that.formatLocalDT(that.toLocalISOString(minDate)),
                endStr: that.formatLocalDT(that.toLocalISOString(maxDate)),
                totalHours: totalHours === 0 ? 1 : totalHours,
                startObj: minDate
            });

            // Fetch resources to build the grid
            var oModel = that.getView().getModel();
            var oResourceBinding = oModel.bindList("/Resources");
            oResourceBinding.requestContexts().then(function (aResCtx) {
                var aResources = aResCtx.map(function(c) {
                    return { id: c.getProperty("ID"), name: c.getProperty("name"), role: c.getProperty("role") };
                });
                that._computeResourceGrid(minDate, maxDate, aTasks, aResources);
            });
        }
    }).catch(function(oError) {
        // Log cleanly without breaking the app
        console.warn("Could not load tasks for timeline (might be unresolved or still loading):", oError.message);
    });
},
          
        // ==========================================
        // Grid & Date Handlers (Left exactly as is)
        // ==========================================
        _computeResourceGrid: function (minDate, maxDate, aTasks, aResources) {
            var gridStart = new Date(minDate);
            var day = gridStart.getDay() || 7;
            if (day !== 1) gridStart.setDate(gridStart.getDate() - (day - 1));
            gridStart.setHours(9, 0, 0, 0);

            var gridEnd = new Date(maxDate);
            var endDay = gridEnd.getDay() || 7;
            if (endDay !== 7) gridEnd.setDate(gridEnd.getDate() + (7 - endDay));
            gridEnd.setHours(23, 59, 59, 999);

            var aDays = [];
            var dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri"];
            var current = new Date(gridStart);

            while (current < gridEnd) {
                for (var i = 0; i < 5; i++) {
                    var d = new Date(current);
                    d.setDate(d.getDate() + i);
                    d.setHours(9, 0, 0, 0);
                    var dEnd = new Date(d);
                    dEnd.setHours(17, 0, 0, 0);

                    aDays.push({
                        label: dayNames[i] + " " + (d.getMonth() + 1) + "/" + d.getDate(),
                        startMs: d.getTime(),
                        endMs: dEnd.getTime()
                    });
                }
                current.setDate(current.getDate() + 7);
            }

            var oRolesMap = {};
            var aUniqueRoles = [];
            aResources.forEach(function (r) {
                if (aUniqueRoles.indexOf(r.role) === -1) {
                    aUniqueRoles.push(r.role);
                    oRolesMap[r.role] = new Array(aDays.length).fill(0);
                }
            });

            aTasks.forEach(function (task) {
                if (!task.resourceId) return;
                var res = aResources.find(function (r) { return r.id === task.resourceId; });
                if (!res) return;

                var role = res.role;
                var tStart = new Date(task.startDate).getTime();
                var tEnd = new Date(task.endDate).getTime();

                aDays.forEach(function (day, dIdx) {
                    var overlapStart = Math.max(tStart, day.startMs);
                    var overlapEnd = Math.min(tEnd, day.endMs);
                    if (overlapStart < overlapEnd) {
                        var overlapHours = (overlapEnd - overlapStart) / (1000 * 60 * 60);
                        oRolesMap[role][dIdx] += overlapHours;
                    }
                });
            });

            var aResourceAllocation = [];
            for (var role in oRolesMap) {
                aResourceAllocation.push({
                    role: role,
                    hours: oRolesMap[role].map(function (h) { return Math.round(h * 10) / 10; })
                });
            }

            this.getView().getModel("ui").setProperty("/resourceAllocation", aResourceAllocation);
            this._buildResourceTableGrid(aDays);
        },

        _buildResourceTableGrid: function (aDays) {
            var oTable = this.byId("resourceTable");
            if (!oTable) return;

            oTable.destroyColumns();
            oTable.unbindItems();

            if (aDays.length === 0) return;

            oTable.addColumn(new Column({ header: new Label({ text: "Role" }), width: "12rem" }));

            aDays.forEach(function (day) {
                oTable.addColumn(new Column({ header: new Label({ text: day.label }), hAlign: "Center", width: "4rem" }));
            });

            oTable.bindItems({
                path: "ui>/resourceAllocation",
                factory: function (sId, oContext) {
                    var aCells = [new Text({ text: "{ui>role}" })];
                    aDays.forEach(function (day, index) {
                        aCells.push(new Text({ text: "{= ${ui>hours/" + index + "} > 0 ? ${ui>hours/" + index + "} : '-' }" }));
                    });
                    return new ColumnListItem({ cells: aCells });
                }
            });
        },

        snapToWorkingHours: function (d) {
            if (d.getDay() === 0) { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
            else if (d.getDay() === 6) { d.setDate(d.getDate() + 2); d.setHours(9, 0, 0, 0); }
            else if (d.getHours() < 9) { d.setHours(9, 0, 0, 0); }
            else if (d.getHours() >= 17 && (d.getHours() > 17 || d.getMinutes() > 0)) {
                d.setDate(d.getDate() + 1);
                d.setHours(9, 0, 0, 0);
                if (d.getDay() === 6) d.setDate(d.getDate() + 2);
            }
        },

        addWorkingHours: function (dateStr, hours) {
            var d = new Date(dateStr);
            if (isNaN(d.getTime())) return dateStr;
            this.snapToWorkingHours(d);

            var remaining = hours;
            while (remaining > 0) {
                var currentHourFrac = d.getHours() + d.getMinutes() / 60;
                var availableToday = 17 - currentHourFrac;

                if (remaining <= availableToday) {
                    d.setMinutes(d.getMinutes() + remaining * 60);
                    remaining = 0;
                } else {
                    remaining -= availableToday;
                    d.setDate(d.getDate() + 1);
                    d.setHours(9, 0, 0, 0);
                    this.snapToWorkingHours(d);
                }
            }
            return this.toLocalISOString(d);
        },

        getDefaultStartDate: function () {
            var d = new Date();
            this.snapToWorkingHours(d);
            return this.toLocalISOString(d);
        },

        toLocalISOString: function (d) {
            if (isNaN(d.getTime())) return "";
            var pad = function (n) { return n.toString().padStart(2, "0"); };
            // Returns OData V4 compatible Edm.DateTimeOffset format
            return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":00Z";
        },

        formatLocalDT: function (isoString) {
            if (!isoString) return "";
            return isoString.replace("T", " ").replace("Z", "");
        },
        createNewTemplate: function () {
    var oList = this.byId("templateMasterList");
    var oBinding = oList.getBinding("items");
    var oUIModel = this.getView().getModel("ui");

    if (!oBinding) {
        return;
    }

    // 1. Create the new template via OData V4 list binding
    // We only provide the default name. The UUID is generated by CAP.
    var oNewContext = oBinding.create({
        name: "New Custom Template"
    });

    // 2. Clear any existing selection in the master list
    oList.removeSelections(true);

    // 3. Bind the details (tasks table and header) directly to this new context.
    // We use setBindingContext instead of bindElement because the new record doesn't have a backend ID yet.
    var oTasksTable = this.byId("templateTasksTable");
    oTasksTable.setBindingContext(oNewContext);

    // 4. Automatically turn on Edit mode so the user can immediately type the new name and add tasks
    oUIModel.setProperty("/templateEditing", true);
    
    // Clear the selected ID in the UI model since it's transient
    oUIModel.setProperty("/selectedTemplateId", null);

    // 5. Attach a promise to know when it successfully saves to the database
    oNewContext.created().then(function () {
        // Once successfully saved, it will have a real ID. Update the UI model.
        var sRealId = oNewContext.getProperty("ID");
        oUIModel.setProperty("/selectedTemplateId", sRealId);
        
        // Re-bind using the absolute path now that it's permanent
        oTasksTable.bindElement({
            path: "/Templates(" + sRealId + ")"
        });
    }).catch(function (oError) {
        if (!oError.canceled) {
            MessageBox.error("Failed to create template: " + oError.message);
        }
    });
},
onTemplateSelect: function (oEvent) {
    var oContext = oEvent.getParameter("listItem").getBindingContext();
    var sTemplateId = oContext.getProperty("ID");
    
    this.getView().getModel("ui").setProperty("/selectedTemplateId", sTemplateId);

    // Clear any transient context that might have been set by createNewTemplate
    var oTasksTable = this.byId("templateTasksTable");
    oTasksTable.setBindingContext(null);

    // Bind the table to the selected template's path
    oTasksTable.bindElement({
        path: "/Templates(" + sTemplateId + ")"
    });
},

// ==========================================
// Project Dialog Handlers
// ==========================================

createNewProject: function () {
    var oView = this.getView();
    var oUIModel = oView.getModel("ui");

    // 1. Clear the input field before opening
    oUIModel.setProperty("/newProjectName", "");

    // 2. Load the fragment if it hasn't been loaded yet
    if (!this._pCreateProjectDialog) {
        this._pCreateProjectDialog = Fragment.load({
            id: oView.getId(),
            // Make sure this path matches your exact fragment location!
            name: "project1.fragment.Project", 
            controller: this
        }).then(function (oDialog) {
            // Connect dialog to the view's model and lifecycle
            oView.addDependent(oDialog);
            return oDialog;
        });
    }

    // 3. Open the dialog
    this._pCreateProjectDialog.then(function (oDialog) {
        oDialog.open();
    });
},

onCreateProjectSave: function () {
    var oUIModel = this.getView().getModel("ui");
    var sProjectName = oUIModel.getProperty("/newProjectName");

    // Validation: Ensure the name isn't empty
    if (!sProjectName || sProjectName.trim() === "") {
        MessageToast.show("Please enter a valid Project Name.");
        return;
    }

    // Get the list binding for Projects from the Select dropdown
    var oSelect = this.byId("projectSelect");
    var oBinding = oSelect.getBinding("items");

    if (!oBinding) {
        MessageBox.error("Project list is not bound.");
        return;
    }

    // Create the new project in the OData V4 backend
    var oNewContext = oBinding.create({
        name: sProjectName.trim()
    });

    var that = this;

    // Wait for the backend to confirm creation and generate the UUID
    oNewContext.created().then(function () {
        // Retrieve the newly generated ID
        var sNewId = oNewContext.getProperty("ID");

        // Update the UI model so the dropdown selects the new project
        oUIModel.setProperty("/selectedProjectId", sNewId);

        // Bind the tasks table (WBS) to the newly created project
        that.byId("wbsTable").bindElement({
            path: "/Projects(" + sNewId + ")"
        });

        // Close dialog and show success message
        that.byId("createProjectDialog").close();
        MessageToast.show("Project '" + sProjectName + "' created successfully.");
        
    }).catch(function (oError) {
        if (!oError.canceled) {
            MessageBox.error("Failed to create project: " + oError.message);
        }
    });
},

onCreateProjectCancel: function () {
    this.byId("createProjectDialog").close();
}
    });
});
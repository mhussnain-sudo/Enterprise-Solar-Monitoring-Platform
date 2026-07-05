"use client";
import React, { useState, useCallback, useEffect, useRef } from "react";
import Image from "next/image";
import { TbBellRingingFilled } from "react-icons/tb";
import { IoIosAlarm } from "react-icons/io";
import { FaCalendarAlt } from "react-icons/fa";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { PiExportBold } from "react-icons/pi";
import AlarmTableHuawei from "@/components/alarmManagementTableHuawei";
import AlarmTableSolarFlux from "@/components/alarmManagementTableSolarflux";
import axios from "axios";
import config from "@/config";

function page() {
  const [activeTab, setActiveTab] = useState("SolarFlux");
  const [alarmsType, setAlarmsType] = useState("Active");
  const baseUrl = config.BASE_URL;
  const apiUrl = config.API_URL

  const [loading, setLoading] = useState(false);
  // severity toggles: default all true (show all severities)
  const [toggles, setToggles] = useState({
    red: true,
    orange: true,
    yellow: true,
    blue: true,
  });

  const toggleSwitch = (color) => {
    setToggles((prev) => ({ ...prev, [color]: !prev[color] }));
  };

  const [activeAlarms, setActiveAlarms] = useState([]);
  const [activeAlarmsSolarFlux, setActiveAlarmsSolarFlux] = useState([]);
  const [plants, setPlants] = useState([]);
  const [deviceTypes, setDeviceTypes] = useState([]);
  const [sns, setSns] = useState([]);
  const [alarmNames, setAlarmNames] = useState([]);
  const [alarmIds, setAlarmIds] = useState([]);

  // SolarFlux specific states
  const [plantsSolarFlux, setPlantsSolarFlux] = useState([]);
  const [alarmNamesSolarFlux, setAlarmNamesSolarFlux] = useState([]);
  const [selectedPlantSolarFlux, setSelectedPlantSolarFlux] = useState("");
  const [selectedAlarmNameSolarFlux, setSelectedAlarmNameSolarFlux] = useState("");
  const [filtersSolarFlux, setFiltersSolarFlux] = useState(null);

  const [dateRange, setDateRange] = useState([null, null]);
  const [startDate, endDate] = dateRange;
  // Selected filter values
  const [selectedPlant, setSelectedPlant] = useState("");
  const [selectedDeviceType, setSelectedDeviceType] = useState("");
  const [selectedSN, setSelectedSN] = useState("");
  const [selectedAlarmName, setSelectedAlarmName] = useState("");
  const [selectedAlarmId, setSelectedAlarmId] = useState("");
  const [filters, setFilters] = useState(null);
  const tableRef = useRef();
  const [lastUpdateDate, setLastUpdateDate] = useState("");
  const [lastUpdateTime, setLastUpdateTime] = useState("");
  const [lastUpdateDateSolarFlux, setLastUpdateDateSolarFlux] = useState("");
  const [lastUpdateTimeSolarFlux, setLastUpdateTimeSolarFlux] = useState("");
  const [countdown, setCountdown] = useState(5 * 60); // 5 minutes countdown in seconds
  const [countdownSolarFlux, setCountdownSolarFlux] = useState(0);

  useEffect(() => {
    let isFetching = false;
    let countdownTimer;

    const fetchAlarms = async () => {
      if (isFetching) return;
      isFetching = true;

      try {
        const response = await axios.get(
          `${baseUrl}solarfusion-alarms`
        );

        const apiResponse = Array.isArray(response.data)
          ? response.data
          : Array.isArray(response.data.data)
            ? response.data.data
            : [];

        setActiveAlarms(apiResponse);

        // Extract unique dropdown values efficiently
        setPlants([...new Set(apiResponse.map((a) => a.stationName))]);

        const devTypeLabels = apiResponse.map((a) =>
          a.devTypeId === 1
            ? "Inverter"
            : a.devTypeId === 2 || a.devTypeId === 63
              ? "Smart Logger"
              : a.devTypeId
        );
        setDeviceTypes([...new Set(devTypeLabels)]);
        setSns([...new Set(apiResponse.map((a) => a.esnCode))]);
        setAlarmNames([...new Set(apiResponse.map((a) => a.alarmName))]);
        setAlarmIds([...new Set(apiResponse.map((a) => a.alarmId))]);

        // ✅ Update timestamps
        const now = new Date();
        setLastUpdateDate(now.toLocaleDateString());
        setLastUpdateTime(now.toLocaleTimeString());

        // ✅ Reset countdown
        setCountdown(5 * 60);
      } catch (error) {
        console.error("Error fetching alarms:", error);
      } finally {
        isFetching = false; // ✅ Allow next fetch
      }
    };

    // ✅ Initial fetch
    fetchAlarms();

    // ✅ Countdown interval (every second)
    countdownTimer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          fetchAlarms(); // only one call will happen safely
          return 5 * 60;
        }
        return prev - 1;
      });
    }, 1000);

    // ✅ Cleanup
    return () => {
      clearInterval(countdownTimer);
      isFetching = false;
    };
  }, []);

  // Fetch SolarFlux alarms
  useEffect(() => {
    let isFetching = false;
    let countdownTimer;

    const fetchSolarFluxAlarms = async () => {
      if (isFetching) return;
      isFetching = true;

      try {
        const response = await axios.get(`${apiUrl}custom-alarms`);

        const apiResponse = Array.isArray(response.data.data)
          ? response.data.data
          : [];

        setActiveAlarmsSolarFlux(apiResponse);

        // Extract unique plants and alarm names for dropdowns
        const uniquePlants = [...new Set(apiResponse.map((a) => a.plant).filter(Boolean))];
        const uniqueAlarmNames = [...new Set(apiResponse.map((a) => a.status).filter(Boolean))];

        setPlantsSolarFlux(uniquePlants);
        setAlarmNamesSolarFlux(uniqueAlarmNames);

        // Update timestamps
        const now = new Date();
        setLastUpdateDateSolarFlux(now.toLocaleDateString());
        setLastUpdateTimeSolarFlux(now.toLocaleTimeString());

        // Calculate seconds until next update (:15 and :45 marks)
        const nextTarget = new Date(now);
        const mins = now.getMinutes();
        if (mins < 15) {
          nextTarget.setMinutes(15, 0, 0);
        } else if (mins < 45) {
          nextTarget.setMinutes(45, 0, 0);
        } else {
          nextTarget.setHours(nextTarget.getHours() + 1);
          nextTarget.setMinutes(15, 0, 0);
        }
        setCountdownSolarFlux(Math.floor((nextTarget.getTime() - now.getTime()) / 1000));

      } catch (error) {
        console.error("Error fetching SolarFlux alarms:", error);
      } finally {
        isFetching = false;
      }
    };

    // Initial fetch
    fetchSolarFluxAlarms();

    // Countdown interval (every second)
    countdownTimer = setInterval(() => {
      setCountdownSolarFlux((prev) => {
        if (prev <= 1) {
          fetchSolarFluxAlarms();
          return 1800; // 30 minutes fallback
        }
        return prev - 1;
      });
    }, 1000);

    // Cleanup
    return () => {
      clearInterval(countdownTimer);
      isFetching = false;
    };
  }, []);

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <div>
      <div className="flex space-x-2 border-b border-gray-700 mb-6">
        <button
          className={`px-6 py-3 cursor-pointer rounded-t-sm  ${activeTab === "SolarFlux"
            ? "text-[#0073DA] bg-[#074C8A4F] border-2 border-[#074C8A]"
            : "text-white bg-[#2F333E]"
            }`}
          onClick={() => setActiveTab("SolarFlux")}
        // disabled={true}
        // aria-disabled={true}
        >
          SolarFlux
        </button>
        <button
          className={`px-6 py-3 cursor-pointer rounded-t-sm ${activeTab === "Huawei"
            ? " text-[#0073DA] bg-[#074C8A4F] border-2 border-[#074C8A]"
            : "text-white bg-[#2F333E]"
            }`}
          onClick={() => setActiveTab("Huawei")}
        >
          Huawei
        </button>
      </div>

      {activeTab === "SolarFlux" && (
        <>
          <div className="h-auto w-full text-white">
            <div className="flex justify-center items-center ">
              <div className="bg-[#1B2232] rounded-lg flex ">
                <button
                  onClick={() => setAlarmsType("Active")}
                  className={` cursor-pointer flex items-center justify-center rounded-lg ${alarmsType === "Active"
                    ? "border-[3px] border-[#0090FF] text-white"
                    : "border-[3px] border-[#1B2232]  text-gray-300"
                    }`}
                >
                  <span className="flex items-center justify-center  px-6 py-1 rounded-lg text-[15.58px]">
                    <TbBellRingingFilled className="mr-2" />
                    Active
                  </span>
                </button>

                <button
                  onClick={() => setAlarmsType("Historic")}
                  className={` flex items-center justify-center rounded-lg cursor-not-allowed opacity-50 ${alarmsType === "Historic"
                    ? "border-[3px] border-[#0090FF]  text-white"
                    : "border-[3px] border-[#1B2232] text-gray-300"
                    }`}
                  disabled={true}
                  aria-disabled={true}
                >
                  <span className="flex items-center justify-center  px-6 py-1 rounded-lg text-[15.58px]">
                    <IoIosAlarm className="mr-2" />
                    Historic
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div className="w-full mt-5 px-3 sm:px-4 lg:px-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">

              {/* Card 1 - Active */}
              <div className="p-5 bg-gradient-to-r from-[#070b15] to-[#0e121b] shadow-md">
                <div className="flex flex-col items-center justify-center gap-2 sm:gap-3 h-full text-center">
                  <span className="text-[#99A1B7] text-sm sm:text-base md:text-lg uppercase tracking-wide">
                    Active Count
                  </span>
                  <span className="text-white text-xl sm:text-2xl md:text-3xl font-semibold">
                    {activeAlarmsSolarFlux.length || 0}
                  </span>
                </div>
              </div>

              {/* Card 2 - Disabled */}
              <div className="relative p-5 bg-gray-700 opacity-70 cursor-not-allowed">
                <div className="flex flex-col items-center justify-center gap-2 sm:gap-3 h-full text-center">
                  <span className="text-gray-400 text-sm sm:text-base md:text-lg uppercase tracking-wide">
                    Tickets Created
                  </span>
                  <span className="text-gray-500 text-xl sm:text-2xl md:text-3xl font-semibold">
                    —
                  </span>
                </div>
              </div>

              {/* Card 3 - Disabled */}
              <div className="relative p-5 bg-gray-700 opacity-70 cursor-not-allowed">
                <div className="flex flex-col items-center justify-center gap-2 sm:gap-3 h-full text-center">
                  <span className="text-gray-400 text-sm sm:text-base md:text-lg uppercase tracking-wide">
                    Tickets Creation Rate (%)
                  </span>
                  <span className="text-gray-500 text-xl sm:text-2xl md:text-3xl font-semibold">
                    —
                  </span>
                </div>
              </div>

            </div>
          </div>


          <div className="flex justify-between items-center mb-5">

            <div className="flex flex-wrap  items-center space-x-5  whitespace-nowrap text-white">
              {/* Plant Name */}
              <div className="flex items-center space-x-2 pt-5">
                <label className="text-lg">Plant Name:</label>
                <select
                  value={selectedPlantSolarFlux}
                  onChange={(e) => setSelectedPlantSolarFlux(e.target.value)}
                  className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[250px] text-[14px] [&>option]:bg-[#0D2D42]"
                >
                  <option value="">Select Plant</option>
                  {plantsSolarFlux.map((plant, idx) => (
                    <option key={idx} value={plant}>
                      {plant}
                    </option>
                  ))}
                </select>
              </div>

              {/* Alarm Name */}
              <div className="flex items-center space-x-2 pt-5">
                <label className="text-lg">Alarm Name:</label>
                <select
                  value={selectedAlarmNameSolarFlux}
                  onChange={(e) => setSelectedAlarmNameSolarFlux(e.target.value)}
                  className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
                >
                  <option value="">Select Alarm</option>
                  {alarmNamesSolarFlux.map((name, idx) => (
                    <option key={idx} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Interval */}
              <div className="flex gap-3 justify-center items-center  pt-5 opacity-50 cursor-not-allowed">
                <div className="flex items-center gap-2 ">
                  <label className="text-lg">Interval:</label>
                  <div className="text-[14px] relative inline-flex min-w-[170px] pointer-events-none">
                    <DatePicker
                      selectsRange={true}
                      startDate={startDate}
                      endDate={endDate}
                      maxDate={new Date()}
                      onChange={(update) => {
                        setDateRange(update);
                      }}
                      dateFormat="yyyy-MM-dd"
                      placeholderText="Start Date - End Date"
                      className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] text-[14px] pr-8 w-[200px] placeholder:text-[#99A1B7]"
                      popperPlacement="bottom-start"
                      popperClassName="z-50"
                      disabled={true}
                    />
                    <FaCalendarAlt className="absolute top-2 right-2 text-white pointer-events-none" />
                  </div>
                </div>


              </div>
            </div>

            {/* Button */}
            <button
              onClick={() => {
                // Build filters object and pass to AlarmTable
                setFiltersSolarFlux({
                  plant: selectedPlantSolarFlux || null,
                  alarmName: selectedAlarmNameSolarFlux || null,
                });
              }}
              className="bg-[#0090FF] px-4 h-[32px] rounded-xs text-white hover:opacity-90 cursor-pointer"
            >
              Generate
            </button>
          </div>

          <div className=" flex justify-between items-center whitespace-nowrap space-x-5  h-auto w-full font-Inter">
            <div className="text-white flex gap-6 text-center w-auto">
              <p>Last Update: {lastUpdateDateSolarFlux || "--/--/----"}</p>
              <p>{lastUpdateTimeSolarFlux || "--:--:--"}</p>
              <p>Update in: {formatTime(countdownSolarFlux)}</p>
            </div>

            <div className="text-white flex justify-center items-center gap-6 text-center w-auto ">


              <button
                onClick={() => tableRef.current?.exportToExcel()}
                className="border-2 border-[#99A1B7] p-2 rounded-sm hover:opacity-90 cursor-pointer"
              >
                <PiExportBold size={18} />
              </button>
            </div>
          </div>

          <AlarmTableSolarFlux
            activeAlarms={activeAlarmsSolarFlux}
            filters={filtersSolarFlux}
            severityToggles={toggles}
            ref={tableRef}
          />


        </>)}

      {activeTab === "Huawei" && (
        <>
          <div className="h-auto w-full text-white">
            <div className="flex justify-center items-center ">
              <div className="bg-[#1B2232] rounded-lg flex ">
                <button
                  onClick={() => setAlarmsType("Active")}
                  className={` cursor-pointer flex items-center justify-center rounded-lg ${alarmsType === "Active"
                    ? "border-[3px] border-[#0090FF] text-white"
                    : "border-[3px] border-[#1B2232]  text-gray-300"
                    }`}
                >
                  <span className="flex items-center justify-center  px-6 py-1 rounded-lg text-[15.58px]">
                    <TbBellRingingFilled className="mr-2" />
                    Active
                  </span>
                </button>

                <button
                  onClick={() => setAlarmsType("Historic")}
                  className={` flex items-center justify-center rounded-lg cursor-not-allowed opacity-50 ${alarmsType === "Historic"
                    ? "border-[3px] border-[#0090FF]  text-white"
                    : "border-[3px] border-[#1B2232] text-gray-300"
                    }`}
                  disabled={true}
                  aria-disabled={true}
                >
                  <span className="flex items-center justify-center  px-6 py-1 rounded-lg text-[15.58px]">
                    <IoIosAlarm className="mr-2" />
                    Historic
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div className=" flex flex-wrap  items-center space-x-5  whitespace-nowrap text-white  mb-5">
            {/* Plant Name */}
            <div className="flex items-center space-x-2 pt-5">
              <label className="text-lg">Plant Name:</label>
              <select
                value={selectedPlant}
                onChange={(e) => setSelectedPlant(e.target.value)}
                className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
              >
                <option value="">Select Plant</option>
                {plants.map((plant, idx) => (
                  <option key={idx} value={plant}>
                    {plant}
                  </option>
                ))}
              </select>
            </div>

            {/* Device Type - controlled */}
            <div className="flex items-center space-x-2 pt-5">
              <label className="text-lg">Device Type:</label>
              <select
                value={selectedDeviceType}
                onChange={(e) => setSelectedDeviceType(e.target.value)}
                className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
              >
                <option value="">Select Device</option>
                {deviceTypes.map((dev, idx) => (
                  <option key={idx} value={dev}>
                    {dev}
                  </option>
                ))}
              </select>
            </div>

            {/* SN */}
            <div className="flex items-center space-x-2 pt-5">
              <label className="text-lg">SN:</label>
              <select
                value={selectedSN}
                onChange={(e) => setSelectedSN(e.target.value)}
                className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
              >
                <option value="">Select SN</option>
                {sns.map((sn, idx) => (
                  <option key={idx} value={sn}>
                    {sn}
                  </option>
                ))}
              </select>
            </div>

            {/* Alarm Name */}
            <div className="flex items-center space-x-2 pt-5">
              <label className="text-lg">Alarm Name:</label>
              <select
                value={selectedAlarmName}
                onChange={(e) => setSelectedAlarmName(e.target.value)}
                className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
              >
                <option value="">Select Alarm</option>
                {alarmNames.map((name, idx) => (
                  <option key={idx} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            {/* Alarm ID */}
            <div className="flex items-center space-x-2 pt-5">
              <label className="text-lg">Alarm ID:</label>
              <select
                value={selectedAlarmId}
                onChange={(e) => setSelectedAlarmId(e.target.value)}
                className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
              >
                <option value="">Select ID</option>
                {alarmIds.map((id, idx) => (
                  <option key={idx} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </div>

            {/* Interval */}
            <div className="flex gap-3 justify-center items-center  pt-5">
              <div className="flex items-center gap-2 ">
                <label className="text-lg">Interval:</label>
                <div className="text-[14px] relative inline-flex min-w-[170px]">
                  <DatePicker
                    selectsRange={true}
                    startDate={startDate}
                    endDate={endDate}
                    maxDate={new Date()}
                    onChange={(update) => {
                      setDateRange(update);
                    }}
                    dateFormat="yyyy-MM-dd"
                    placeholderText="Start Date - End Date"
                    className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] text-[14px] pr-8 w-[200px] placeholder:text-[#99A1B7]"
                    popperPlacement="bottom-start"
                    popperClassName="z-50"
                  />
                  <FaCalendarAlt className="absolute top-2 right-2 text-white pointer-events-none" />
                </div>
              </div>

              {/* Button */}
              <button
                onClick={() => {
                  // Build filters object and pass to AlarmTable
                  setFilters({
                    plant: selectedPlant || null,
                    deviceType: selectedDeviceType || null,
                    sn: selectedSN || null,
                    alarmName: selectedAlarmName || null,
                    alarmId: selectedAlarmId || null,
                    startDate: startDate || null,
                    endDate: endDate || null,
                  });
                }}
                className="bg-[#0090FF] px-4 h-[32px] rounded-xs text-white hover:opacity-90 cursor-pointer"
              >
                Generate
              </button>
            </div>
          </div>

          <div className=" flex justify-between items-center whitespace-nowrap space-x-5  h-auto w-full font-Inter">
            <div className="text-white flex gap-6 text-center w-auto">
              <p>Last Update: {lastUpdateDate || "--/--/----"}</p>
              <p>{lastUpdateTime || "--:--:--"}</p>
              <p>Update in: {formatTime(countdown)}</p>
            </div>

            <div className="text-white flex justify-center items-center gap-6 text-center w-auto ">
              {/* <div className="flex gap-6 rounded-xl">
                {Object.entries(toggles).map(([color, active]) => (
                  <div
                    key={color}
                    onClick={() => toggleSwitch(color)}
                    className={`w-10 h-5 flex items-center rounded-full cursor-pointer transition-all duration-300 ${
                      active ? "bg-gray-300" : "bg-gray-300"
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full transform transition-all duration-300 ${
                        active ? "translate-x-5" : "translate-x-1"
                      } ${
                        color === "red"
                          ? "bg-red-600"
                          : color === "orange"
                          ? "bg-orange-500"
                          : color === "yellow"
                          ? "bg-yellow-500"
                          : "bg-blue-500"
                      }`}
                    ></div>
                  </div>
                ))}
              </div> */}
              <div className="flex gap-6 rounded-xl">
                {Object.entries(toggles).map(([color, active]) => {
                  const label =
                    color === "red"
                      ? "Critical"
                      : color === "orange"
                        ? "Major"
                        : color === "yellow"
                          ? "Minor"
                          : "Warning";

                  return (
                    <div key={color} className="relative group">
                      {/* Switch */}
                      <div
                        onClick={() => toggleSwitch(color)}
                        className={`w-10 h-5 flex items-center rounded-full cursor-pointer transition-all duration-300 ${active ? "bg-gray-300" : "bg-gray-300"
                          }`}
                      >
                        <div
                          className={`w-4 h-4 rounded-full transform transition-all duration-300 ${active ? "translate-x-5" : "translate-x-1"
                            } ${color === "red"
                              ? "bg-red-600"
                              : color === "orange"
                                ? "bg-orange-500"
                                : color === "yellow"
                                  ? "bg-yellow-500"
                                  : "bg-blue-500"
                            }`}
                        ></div>
                      </div>

                      {/* Tooltip */}
                      <span className="absolute bottom-[120%] left-1/2 -translate-x-1/2 text-xs text-white px-2 py-1 rounded-md opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap backdrop-blur-lg bg-[#666666]/37 border border-[#0090FFB2] shadow-lg">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <button
                onClick={() => tableRef.current?.exportToExcel()}
                className="border-2 border-[#99A1B7] p-2 rounded-sm hover:opacity-90 cursor-pointer"
              >
                <PiExportBold size={18} />
              </button>
            </div>
          </div>

          <AlarmTableHuawei
            activeAlarms={activeAlarms}
            filters={filters}
            severityToggles={toggles}
            ref={tableRef}
          />
        </>
      )}
    </div>
  );
}

export default page;

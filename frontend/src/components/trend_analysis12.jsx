"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FaCalendarAlt } from "react-icons/fa";
import CustomSelectDropdown from "./selectField/SelectFieldDropdown";
import * as am4core from "@amcharts/amcharts4/core";
import * as am4charts from "@amcharts/amcharts4/charts";
import am4themes_animated from "@amcharts/amcharts4/themes/animated";
import config from "@/config";
import { subDays } from "date-fns";
import ExcelJS from "exceljs";

const deviceOptions = [
  { value: "plant", label: "Plant" },
  { value: "inverter", label: "Inverter" },
  { value: "mppt", label: "MPPT" },
  { value: "pv", label: "PV" },
];
const kpiOptions = [
  { value: "SpecificYield", label: "Specific Yield (kWh/kWp)" },
  { value: "PerformanceRatio", label: "Performance Ratio (%)" },
  { value: "Deviation", label: "Deviation" },
  { value: "Power", label: "Rated Capacity (kWp)" },
  { value: "Production", label: "Active Power (kW)" },
  { value: "Irradiance", label: "Irradiance (kW/m²)" },
  { value: "Suppression", label: "Suppression (kWh)" },
  { value: "Theoretical Yield", label: "Theoretical Yield" },
  { value: "PredictedPower", label: "Predicted Power" },
  { value: "WAPDA POWER", label: "Wapda Power (kW)" },
];

const resolutionOptions = [
  { value: "5 Mins", label: "5-Minute" },
  { value: "hour", label: "Hourly" },
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
  { value: "quarter", label: "Quarterly" },
  { value: "halfyear", label: "Half-Year" },
  { value: "year", label: "Year" },
];
const kpiValueMap = {
  SpecificYield: "SPECIFIC YIELD",
  PerformanceRatio: "PERFORMANCE RATIO",
  Deviation: "DEVIATION",
  Power: "POWER",
  Production: "PRODUCTION",
  Irradiance: "IRRADIANCE",
  Suppression: "SUPPRESSION",
  "Deviation SY": "DEVIATION SY",
  PredictedPower: "PREDICTED POWER",
};

const AnalysisSecondChart = () => {
  const yesterday = subDays(new Date(), 1);
  const [dateRange, setDateRange] = useState([yesterday, yesterday]);
  const [plantList, setPlantList] = useState([]);
  const [startDate, endDate] = dateRange;
  const [primaryDropdownList, setPrimaryDropdownList] = useState({});
  const [liveToggle, setLiveToggle] = useState(false);
  const [hasUserGenerated, setHasUserGenerated] = useState(false);

  const [secondaryDropdownList, setSecondaryDropdownList] = useState({});
  const [resolution, setResolution] = useState("5 Mins");
  const [primaryChartData, setPrimaryChartData] = useState([]);
  const [secondaryChartData, setSecondaryChartData] = useState([]);
  const [primarySuppressionData, setPrimarySuppressionData] = useState({});
  const [secondarySuppressionData, setSecondarySuppressionData] = useState({});
  const [primaryProductionKpiData, setPrimaryProductionData] = useState([]);
  const [secondaryProductionKpiData, setSecondaryProductionData] = useState([]);

  const [primaryPredictedPowerData, setPrimaryPredictedPowerData] = useState(
    {}
  );
  const [secondaryPredictedPowerData, setSecondaryPredictedPowerData] =
    useState({});

  // Store combined result for export functionality
  const [combinedResultData, setCombinedResultData] = useState(null);

  // Store raw API responses for export
  const [rawApiResponse, setRawApiResponse] = useState(null);

  // const kpi specific data
  const [prirmaryIrradianceKpi, setPrirmaryIrradianceKpi] = useState([]);
  const [secondaryIrradianceKpi, setSecondaryIrradianceKpi] = useState([]);
  const [prirmaryPowerKpi, setPrirmaryPowerKpi] = useState([]);
  const [secondaryPowerKpi, setSecondaryPowerKpi] = useState([]);
  const [prirmarySpecificYieldKpi, setPrirmarySpecificYieldKpi] = useState([]);
  const [secondarySpecificYieldKpi, setSecondarySpecificYieldKpi] = useState(
    []
  );
  const [prirmaryPerformanceRationKpi, setPrirmaryPerformanceRationKpi] =
    useState([]);
  const [secondaryPerformanceRationKpi, setSecondaryPerformanceRationKpi] =
    useState([]);
  const [prirmaryDeviationKpi, setPrirmaryDeviationKpi] = useState([]);
  const [secondaryDeviationKpi, setSecondaryDeviationKpi] = useState([]);
  const [prirmaryTheoreticalYieldKpi, setPrirmaryTheoreticalYieldKpi] = useState([]);
  const [secondaryTheoreticalYieldKpi, setSecondaryTheoreticalYieldKpi] = useState([]);

  const [loading, setLoading] = useState(false);
  const chartRef = useRef(null);
  const intervalRef = useRef(null);
  const abortControllerRef = useRef(null);
  // State for primary and secondary selections - now storing array of strings
  const [selections, setSelections] = useState({
    primary: {
      plant: [],
      deviceType: [],
      inverters: [],
      params: [],
      kpi: [],
    },
    secondary: {
      plant: [],
      deviceType: [],
      inverters: [],
      params: [],
      kpi: [],
    },
  });
  // console.log("sdeessedecdescecesc", selections);

  useEffect(() => {
    // Clear any existing interval first
    clearExistingInterval();

    // If live toggle is ON and user has generated data, set up auto-refresh
    // Only start auto-refresh when live is enabled, the user has generated
    // data and we're not currently performing a manual generation (loading).
    // We avoid calling handleAutoRefresh() immediately here because a
    // manual "Generate" already performed the fetch — starting the
    // interval immediately from the manual flow caused duplicate calls.
    if (liveToggle && hasUserGenerated && !loading) {
      // console.log("🔄 Live mode activated - auto-refresh every 5 minutes");

      // Set up interval for every 5 minutes (300,000 milliseconds)
      intervalRef.current = setInterval(() => {
        // console.log("🔄 Auto-refreshing data...");
        handleAutoRefresh();
      }, 300000); // 5 minutes = 300,000 ms
    }

    // Cleanup function
    return () => {
      clearExistingInterval();
    };
  }, [liveToggle, hasUserGenerated, loading]);

  const clearExistingInterval = () => {
    if (intervalRef.current) {
      // console.log("🛑 Clearing existing interval...");
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  // ========== Cancel ongoing API calls ==========
  const cancelOngoingRequests = () => {
    if (abortControllerRef.current) {
      // console.log("🚫 Cancelling ongoing API requests...");
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  const completeCleanup = () => {
    clearExistingInterval();
    cancelOngoingRequests();
  };

  const handleAutoRefresh = async () => {
    // Double check if live toggle is still on
    if (!liveToggle) {
      completeCleanup();
      return;
    }

    try {
      // Cancel any ongoing requests before starting new one
      cancelOngoingRequests();

      // Create new abort controller for this request
      abortControllerRef.current = new AbortController();

      // --- Clean KPI Selections ---
      const filterKpiParams = (selections) => {
        const kpiKeys = Object.keys(kpiValueMap);
        return {
          ...selections,
          primary: {
            ...selections.primary,
            params: selections.primary.params.filter(
              (param) => !kpiKeys.includes(param)
            ),
            kpi: [
              ...selections.primary.kpi,
              ...selections.primary.params.filter((param) =>
                kpiKeys.includes(param)
              ),
            ],
          },
          secondary: {
            ...selections.secondary,
            params: selections.secondary.params.filter(
              (param) => !kpiKeys.includes(param)
            ),
            kpi: [
              ...selections.secondary.kpi,
              ...selections.secondary.params.filter((param) =>
                kpiKeys.includes(param)
              ),
            ],
          },
        };
      };

      const filteredSelections = filterKpiParams(selections);
      const { primary, secondary } = filteredSelections;

      // Clean KPI arrays
      const cleanPrimaryKpis = (primary.kpi || []).filter(
        (k) => typeof k === "string" && k.trim() !== "" && k !== null
      );
      const cleanSecondaryKpis = (secondary.kpi || []).filter(
        (k) => typeof k === "string" && k.trim() !== "" && k !== null
      );

      // Build payload for conditional API calls
      const hasDeviceData =
        (primary.params.length > 0 &&
          primary.deviceType[0] &&
          primary.deviceType[0] !== "plant") ||
        (secondary.params.length > 0 &&
          secondary.deviceType[0] &&
          secondary.deviceType[0] !== "plant");

      const shouldFetch =
        cleanPrimaryKpis.length > 0 ||
        cleanSecondaryKpis.length > 0 ||
        hasDeviceData;

      let combinedResult = null;

      if (shouldFetch) {
        const payload = buildPayload(filteredSelections, { live: true });

        // Use the new conditional API calling function with abort signal
        combinedResult = await fetchConditionalData(
          payload,
          filteredSelections,
          abortControllerRef.current.signal
        );

        if (combinedResult) {
          // Set chart data from combined result
          setPrimaryChartData(combinedResult.primary || []);
          setSecondaryChartData(combinedResult.secondary || []);

          // Store combined result data for export functionality
          setCombinedResultData(combinedResult);

          // Store raw API responses for export
          if (combinedResult.rawResponses) {
            console.log("Setting rawApiResponse with:", combinedResult.rawResponses);
            setRawApiResponse(combinedResult.rawResponses);
          }

          // Extract KPI responses for further processing
          const primaryKpiResponse = combinedResult.primaryKpi || {};
          const secondaryKpiResponse = combinedResult.secondaryKpi || {};

          // Process KPI data extraction
          await processKpiData(
            cleanPrimaryKpis,
            cleanSecondaryKpis,
            primaryKpiResponse,
            secondaryKpiResponse,
            primary,
            secondary
          );
        }
      }

      // const fetchPrimarySuppression =
      //   primary.deviceType[0] === "plant" &&
      //   cleanPrimaryKpis.includes("Suppression");
      // const fetchSecondarySuppression =
      //   secondary.deviceType[0] === "plant" &&
      //   cleanSecondaryKpis.includes("Suppression");

      //       const fetchPrimarySuppression =
      //   primary.deviceType[0] === "plant" &&
      //   (cleanPrimaryKpis.includes("Suppression") || cleanPrimaryKpis.includes("PredictedPower"));
      // const fetchSecondarySuppression =
      //   secondary.deviceType[0] === "plant" &&
      //   (cleanSecondaryKpis.includes("Suppression") || cleanSecondaryKpis.includes("PredictedPower"));

      //       if (fetchPrimarySuppression || fetchSecondarySuppression) {
      //         await fetchSuppresssionData(
      //           fetchPrimarySuppression,
      //           fetchSecondarySuppression,
      //           abortControllerRef.current.signal
      //         );
      //       }

      const primaryHasSuppression = selections.primary.kpi.includes("Suppression");
      const primaryHasPredictedPower = selections.primary.kpi.includes("PredictedPower");
      const secondaryHasSuppression = selections.secondary.kpi.includes("Suppression");
      const secondaryHasPredictedPower = selections.secondary.kpi.includes("PredictedPower");

      const fetchPrimarySuppression =
        primary.deviceType[0] === "plant" &&
        (primaryHasSuppression || primaryHasPredictedPower);
      const fetchSecondarySuppression =
        secondary.deviceType[0] === "plant" &&
        (secondaryHasSuppression || secondaryHasPredictedPower);

      if (fetchPrimarySuppression || fetchSecondarySuppression) {
        await fetchSuppresssionData(
          fetchPrimarySuppression,
          fetchSecondarySuppression,
          abortControllerRef.current.signal
        );
      }

      // console.log("✅ Live data refresh completed");
    } catch (error) {
      if (error.name === "AbortError") {
        // console.log("🛑 API request was cancelled");
        return;
      }
      console.error("❌ Error in live data refresh:", error);
    } finally {
      // Clear the abort controller after request completes
      if (abortControllerRef.current) {
        abortControllerRef.current = null;
      }
    }
  };

  // ==========hide button login on the basis of empty state=====================
  const isSectionComplete = (section) => {
    const { plant, deviceType, inverters, params, kpi } = section;
    const selectedDeviceType = deviceType?.[0]; // get the first selected type

    // Case 1: deviceType is "plant" → only need plant + kpi
    if (plant.length > 0 && selectedDeviceType === "plant" && kpi.length > 0) {
      return true;
    }

    // Case 2: deviceType is NOT "plant" → need plant + deviceType + inverters + params
    if (
      plant.length > 0 &&
      selectedDeviceType &&
      selectedDeviceType !== "plant" &&
      inverters.length > 0 &&
      params.length > 0
    ) {
      return true;
    }

    return false;
  };
  const isPrimaryComplete = isSectionComplete(selections.primary);
  const isSecondaryComplete = isSectionComplete(selections.secondary);
  const bothEmpty =
    Object.values(selections.primary).every((arr) => arr.length === 0) &&
    Object.values(selections.secondary).every((arr) => arr.length === 0);
  const isButtonDisabled =
    !startDate ||
    !endDate ||
    !resolution ||
    bothEmpty ||
    (!isPrimaryComplete && !isSecondaryComplete) ||
    (isPrimaryComplete &&
      !isSecondaryComplete &&
      Object.values(selections.secondary).some((arr) => arr.length > 0)) ||
    (isSecondaryComplete &&
      !isPrimaryComplete &&
      Object.values(selections.primary).some((arr) => arr.length > 0));
  // ✅ Final Logic

  // =============================filter data for dropdown==============================
  // Utility function that safely builds dropdown data for primary or secondary section
  const getDropdownData = (section, selections, primaryDropdownList) => {
    const deviceType = selections?.[section]?.deviceType?.[0];
    let getInverters = [];
    let getMppts = [];
    let getPv = [];
    let getParameters = [];

    // Normalize the inverters data structure (handle old and new API)
    let normalizedInverters = [];

    if (
      primaryDropdownList?.inverters &&
      Array.isArray(primaryDropdownList.inverters)
    ) {
      // Check if nested (new structure)
      if (primaryDropdownList.inverters[0]?.plant) {
        normalizedInverters = primaryDropdownList.inverters.flatMap(
          (plantObj) =>
            plantObj.inverters?.map((inv) => ({
              ...inv,
              plant: plantObj.plant,
            })) || []
        );
      } else {
        // Old structure (flat)
        normalizedInverters = primaryDropdownList.inverters;
      }
    }

    // ----- Inverters -----
    getInverters = normalizedInverters.map((item) => ({
      value: item.sn,
      label: item.plant ? `${item.plant}-${item.sn}` : item.sn,
    }));

    // ----- MPPTs -----
    getMppts =
      normalizedInverters.flatMap(
        (inverter) =>
          inverter.mppts?.map((mpptItem) => ({
            value: `${inverter.sn}_${mpptItem.mppt}`,
            label: inverter.plant
              ? `${inverter.plant}-${inverter.sn}_${mpptItem.mppt}`
              : `${inverter.sn}_${mpptItem.mppt}`,
          })) || []
      ) || [];

    // ----- PVs -----
    getPv =
      normalizedInverters.flatMap(
        (inverter) =>
          inverter.mppts?.flatMap((mpptItem) =>
            (mpptItem.strings && mpptItem.strings.length > 0
              ? mpptItem.strings
              : [null]
            ).map((pv) => ({
              value: pv
                ? `${inverter.sn}_${mpptItem.mppt}_${pv}`
                : `${inverter.sn}_${mpptItem.mppt}`,
              label: inverter.plant
                ? `${inverter.plant}-${pv
                  ? `${inverter.sn}_${mpptItem.mppt}_${pv}`
                  : `${inverter.sn}_${mpptItem.mppt}`
                }`
                : pv
                  ? `${inverter.sn}_${mpptItem.mppt}_${pv}`
                  : `${inverter.sn}_${mpptItem.mppt}`,
            }))
          ) || []
      ) || [];

    // ----- Parameters -----
    if (
      deviceType &&
      primaryDropdownList?.paramMappings &&
      primaryDropdownList?.paramMappings?.[deviceType]
    ) {
      getParameters = Object.keys(
        primaryDropdownList.paramMappings[deviceType]
      ).map((key) => ({
        label: key, // show the key as label
        value: primaryDropdownList.paramMappings[deviceType][key], // use the value from the object
        // value: key, // use the value from the object
      }));
    }

    // ----- Device code dropdown options -----
    const deviceCodeOptions =
      deviceType === "inverter"
        ? getInverters
        : deviceType === "mppt"
          ? getMppts
          : deviceType === "pv"
            ? getPv
            : [];

    // ----- Field width -----
    // const deviceCodeFieldWidth =
    //   deviceType === "inverter"
    //     ? 200
    //     : deviceType === "mppt"
    //       ? 200
    //       : deviceType === "pv"
    //         ? 200
    //         : 200;

    // ----- Selected plant -----
    const selectedPlant = selections?.[section]?.plant?.[0] || null;

    return {
      deviceType,
      getInverters,
      getMppts,
      getPv,
      getParameters,
      deviceCodeOptions,
      // deviceCodeFieldWidth,
      selectedPlant,
    };
  };
  const primaryData = getDropdownData(
    "primary",
    selections,
    primaryDropdownList
  );
  const secondaryData = getDropdownData(
    "secondary",
    selections,
    secondaryDropdownList
  );

  // Convert plant list to options with value and label
  const plantOptions = plantList.map((item) => ({
    value: item,
    label: item,
  }));
  const primaylistPayload = selections.primary.plant;
  const secondaryPayload = selections.secondary.plant;

  // =============Formate date================
  const formatDate = (date) => {
    if (!date) return null;
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  // ============= Format timestamp to 24-hour format with proper timezone handling ================
  const formatTimestamp = (timestamp) => {
    if (!timestamp) return "N/A";
    try {
      const date = new Date(timestamp);
      const year = date.getUTCFullYear();
      const month = String(date.getUTCMonth() + 1).padStart(2, "0");
      const day = String(date.getUTCDate()).padStart(2, "0");
      const hours = String(date.getUTCHours()).padStart(2, "0");
      const minutes = String(date.getUTCMinutes()).padStart(2, "0");
      return `${year}-${month}-${day} ${hours}:${minutes}`;
    } catch (e) {
      return "Invalid Date";
    }
  };

  const formatTimestampGenOn = (timestamp) => {
    if (!timestamp) return "N/A";
    try {
      const date = new Date(timestamp);

      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      const hours = String(date.getHours()).padStart(2, "0");   // Local time
      const minutes = String(date.getMinutes()).padStart(2, "0");

      return `${year}-${month}-${day} ${hours}:${minutes}`;
    } catch (e) {
      return "Invalid Date";
    }
  };


  const fetchSuppresssionData = async (
    fetchPrimary = false,
    fetchSecondary = false,
    signal
  ) => {
    try {
      const body = liveToggle
        ? {
          resolution: "5 Mins",
          kpitoggle: true,
          primary: fetchPrimary
            ? { plant: selections.primary.plant || [] }
            : { plant: [] },
          secondary: fetchSecondary
            ? { plant: selections.secondary.plant || [] }
            : { plant: [] },
        }
        : {
          startDate: formatDate(startDate),
          endDate: formatDate(endDate),
          resolution: resolution,
          primary: fetchPrimary
            ? { plant: selections.primary.plant || [] }
            : { plant: [] },
          secondary: fetchSecondary
            ? { plant: selections.secondary.plant || [] }
            : { plant: [] },
        };

      const response = await fetch(
        `${config.API_URL}calculate_suppression_comparison`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        }
      );

      if (!response.ok) {
        console.error("[v0] Suppression fetch failed:", response.status);
        return null;
      }

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        console.error("[v0] Suppression non-JSON response");
        return null;
      }

      const resResult = await response.json();
      if (response.ok) {
        // Check what user has selected
        const primaryHasSuppression = selections.primary.kpi.includes("Suppression");
        const primaryHasPredictedPower = selections.primary.kpi.includes("PredictedPower");
        const secondaryHasSuppression = selections.secondary.kpi.includes("Suppression");
        const secondaryHasPredictedPower = selections.secondary.kpi.includes("PredictedPower");

        // Handle Suppression data - only if user selected Suppression
        if (fetchPrimary && resResult.primary && primaryHasSuppression) {
          setPrimarySuppressionData(resResult.primary);
        } else {
          setPrimarySuppressionData({});
        }

        if (fetchSecondary && resResult.secondary && secondaryHasSuppression) {
          setSecondarySuppressionData(resResult.secondary);
        } else {
          setSecondarySuppressionData({});
        }

        // Handle PredictedPower data - only if user selected PredictedPower
        if (fetchPrimary && resResult.primary && primaryHasPredictedPower) {
          const predictedPowerData = {};
          Object.keys(resResult.primary).forEach(plant => {
            predictedPowerData[plant] = resResult.primary[plant].map(item => ({
              Label: item.Label,
              PredictedPower: item.PredictedPower || 0
            }));
          });
          setPrimaryPredictedPowerData(predictedPowerData);
        } else {
          setPrimaryPredictedPowerData({});
        }

        if (fetchSecondary && resResult.secondary && secondaryHasPredictedPower) {
          const predictedPowerData = {};
          Object.keys(resResult.secondary).forEach(plant => {
            predictedPowerData[plant] = resResult.secondary[plant].map(item => ({
              Label: item.Label,
              PredictedPower: item.PredictedPower || 0
            }));
          });
          setSecondaryPredictedPowerData(predictedPowerData);
        } else {
          setSecondaryPredictedPowerData({});
        }

        // ✅ Return the response for export purposes
        return resResult;
      }
      return null;
    } catch (error) {
      if (error.name === "AbortError") {
        throw error;
      }
      console.error("Error fetching suppression data:", error);
      return null;
    }
  };

  // ==========Fetch all plant list=============
  const fetchAllPlantList = async () => {
    try {
      const response = await fetch(
        `${config.BASE_URL}plantname/allplantslist`,
        { method: "GET" }
      );
      // improved error handling and content type check
      if (!response.ok) {
        console.error("[v0] All plants fetch failed:", response.status);
        return;
      }
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        console.error("[v0] All plants non-JSON response");
        return;
      }
      const resResult = await response.json();
      if (response.ok) {
        setPlantList(resResult);
      }
    } catch (error) {
      console.error(error);
    }
  };
  // ==============fetch dropdown list====================
  const fetchDropdownList = async (plant) => {
    try {
      const response = await fetch(
        `${config.BASE_URL}general-dropdown/get_dropdown_list`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ plants: plant }),
        }
      );
      // improved error handling and content type check
      if (!response.ok) {
        console.error("[v0] Dropdown fetch failed:", response.status);
        return;
      }
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        console.error("[v0] Dropdown non-JSON response");
        return;
      }
      const resResult = await response.json();
      if (response.ok) {
        return resResult;
      }
    } catch (error) {
      console.error(error);
    }
  };

  // Helper function to check if a selection includes Theoretical Yield
  const hasTheoreticalYield = (selections) => {
    const hasPrimaryTheoretical = selections.primary?.kpi?.includes("Theoretical Yield");
    const hasSecondaryTheoretical = selections.secondary?.kpi?.includes("Theoretical Yield");
    return hasPrimaryTheoretical || hasSecondaryTheoretical;
  };

  // Helper function to get KPIs without Theoretical Yield
  const getKpisWithoutTheoreticalYield = (kpis) => {
    return (kpis || []).filter((k) => k !== "Theoretical Yield");
  };

  // Helper function to create Theoretical Yield specific payload
  const buildTheoreticalYieldPayload = (selections) => {
    const formatTheoreticalYieldGroup = (deviceData) => {
      const { plant = [], deviceType, inverters = [], params = [], kpi = [] } = deviceData;

      // Check if this section has Theoretical Yield
      if (!kpi.includes("Theoretical Yield")) {
        return [];
      }

      const normalizedPlantNames = (plant || []).map((p) =>
        typeof p === "string" ? p : p?.value || p?.label || String(p)
      );

      const plantsArray = normalizedPlantNames.map((plantName) => ({
        plant: [plantName],
        ids: [""],
      }));

      return [
        {
          plants: plantsArray,
          kpi: [],
          params: ["Theoretical Yield"],
        },
      ];
    };

    return {
      startDate: formatDate(startDate),
      endDate: formatDate(endDate),
      resolution: resolution.toLowerCase(),
      primary: formatTheoreticalYieldGroup(selections.primary),
      secondary: formatTheoreticalYieldGroup(selections.secondary),
    };
  };

  // Add this helper function before buildPayload
  const formatIrradianceGroup = (deviceData) => {
    const { plant = [], kpi = [] } = deviceData;

    if (!kpi.includes("Irradiance")) return [];

    const normalizedPlantNames = (plant || []).map((p) =>
      typeof p === "string" ? p : p?.value || p?.label || String(p)
    );

    return [
      {
        plants: normalizedPlantNames.map((plantName) => ({
          plant: [plantName],
          ids: [""]
        })),
        kpi: [],
        params: ["Irradiance"] // Important: Irradiance goes in params
      }
    ];
  };

  const buildPayload = (filteredSelections, options = { live: false }) => {
    const { primary, secondary } = filteredSelections;
    const { live } = options;

    const formatDeviceGroup = (deviceData, allInverters) => {
      const {
        deviceType,
        plant = [],
        inverters = [],
        params = [],
        kpi = [],
      } = deviceData;

      const selectedDeviceType = deviceType?.[0];

      // Map KPI names to uppercase and standardized format
      const formattedKpis = (kpi || [])
        .filter((k) => k !== "Suppression" && k !== "PredictedPower")
        .map((k) => {
          const kpiMap = {
            Power: "POWER",
            Production: "PRODUCTION",
            Irradiance: "IRRADIANCE",
            PerformanceRatio: "PERFORMANCE RATIO",
            SpecificYield: "SPECIFIC YIELD",
            Deviation: "DEVIATION",
            "Theoretical Yield": "THEORETICAL YIELD",
          };
          return kpiMap[k] || k.toUpperCase();
        });

      // Special handling: for 5-minute resolution, move Irradiance from KPI to params
      const hasIrradiance = (kpi || []).includes("Irradiance");
      // Special handling: Theoretical Yield stays in KPI as "THEORY POWER"
      const hasTheoretical = (kpi || []).includes("Theoretical Yield");

      let finalFormattedKpis = formattedKpis;
      // copy params so we don't mutate original
      let finalParams = Array.isArray(params) && params.length > 0 ? [...params] : [""];

      // if (resolution === "5 Mins" && hasIrradiance) {
      //   // remove IRRADIANCE from KPI list (formattedKpis are uppercased)
      //   finalFormattedKpis = finalFormattedKpis.filter((fk) => fk !== "IRRADIANCE");

      //   // ensure Irradiance exists in params (use "Irradiance" as param value)
      //   finalParams = finalParams.filter((p) => p !== "");
      //   if (!finalParams.includes("Irradiance")) finalParams.push("Irradiance");
      //   if (finalParams.length === 0) finalParams = ["Irradiance"];
      // }

      // NOTE: Theoretical Yield now stays in KPI list as "THEORY POWER"
      // No longer moving it to params

      // Normalize plant entries: dropdown may return objects {value,label}
      const normalizedPlantNames = (plant || []).map((p) =>
        typeof p === "string" ? p : p?.value || p?.label || String(p)
      );

      // Handle plant-level devices
      if (selectedDeviceType === "plant") {
        return [
          {
            plants: normalizedPlantNames.map((plantName) => ({
              plant: [plantName],
              ids: [""],
            })),
            kpi: finalFormattedKpis,
            params: finalParams,
          },
        ];
      }

      // Handle device-level selections (inverter/mppt/pv)
      // Normalize selected inverter ids if they are objects
      const selectedInverterValues = (inverters || []).map((inv) =>
        typeof inv === "string" ? inv : inv?.value || inv?.label || String(inv)
      );

      const plantsArray = normalizedPlantNames.map((plantName) => {
        let deviceIds = [];

        // Find devices that belong to this plant
        const matchingDevices = allInverters.filter((dev) =>
          dev.label?.toLowerCase().startsWith(plantName.toLowerCase())
        );

        // Filter and format device IDs based on selected devices
        deviceIds = matchingDevices
          .filter((dev) => selectedInverterValues.includes(dev.value))
          .map((dev) => dev.value);

        return {
          plant: [plantName],
          ids: deviceIds,
        };
      });

      // Filter out plants with empty ids for device-level selections (inverter/mppt/pv)
      const filteredPlantsArray = plantsArray.filter((p) => p.ids.length > 0);

      return [
        {
          plants: filteredPlantsArray,
          kpi: finalFormattedKpis,
          params: finalParams,
        },
      ];
    };

    if (live) {
      return {
        resolution: "5 Mins",
        kpitoggle: true,
        primary: formatDeviceGroup(
          primary,
          primaryData.deviceCodeOptions || []
        ),
        secondary: isSecondaryComplete
          ? formatDeviceGroup(secondary, secondaryData.deviceCodeOptions || [])
          : [],
      };
    }

    const payload = {
      startDate: formatDate(startDate),
      endDate: formatDate(endDate),
      resolution: resolution.toLowerCase(),
      primary: formatDeviceGroup(primary, primaryData.deviceCodeOptions || []),
      secondary: isSecondaryComplete
        ? formatDeviceGroup(secondary, secondaryData.deviceCodeOptions || [])
        : [],
    };

    return payload;
  };

  const fetchConditionalData = async (payload, selections, signal) => {
    const { primary, secondary } = selections;

    // Check if Theoretical Yield is selected (before filtering)
    const primaryHasTheoretical = primary.kpi.includes("Theoretical Yield");
    const secondaryHasTheoretical = secondary.kpi.includes("Theoretical Yield");

    // Remove Theoretical Yield from selections for checking other KPIs/params
    const kpisWithoutTheoreticalYield = {
      primary: {
        ...primary,
        kpi: getKpisWithoutTheoreticalYield(primary.kpi),
      },
      secondary: {
        ...secondary,
        kpi: getKpisWithoutTheoreticalYield(secondary.kpi),
      },
    };

    // Check if Irradiance is selected
    const primaryHasIrradiance = primary.kpi.includes("Irradiance");
    const secondaryHasIrradiance = secondary.kpi.includes("Irradiance");
    const hasIrradiance = primaryHasIrradiance || secondaryHasIrradiance;

    // We no longer make a separate irradiance API call. Keep Irradiance in the main payload.
    const kpisWithoutIrradianceAndTheoretical = kpisWithoutTheoreticalYield;


    // Helper: create a payload that strips any Theoretical Yield entries
    const createPayloadWithoutTheoretical = (origPayload, removeIrradiance = false) => {
      if (!origPayload) return origPayload;
      const safeClone = JSON.parse(JSON.stringify(origPayload));

      // NOTE: We intentionally do NOT strip Theoretical Yield here.
      // Theoretical Yield will be sent as a param in the main payload (handled in buildPayload).
      const cleanGroup = (group) => {
        if (group.kpi && Array.isArray(group.kpi)) {
          group.kpi = group.kpi.filter(
            (k) => (!removeIrradiance || (k !== "Irradiance" && k !== "IRRADIANCE"))
          );
        }
        if (group.params && Array.isArray(group.params)) {
          group.params = group.params.filter(
            (p) => (!removeIrradiance || (p !== "Irradiance" && p !== "IRRADIANCE"))
          );
        }
        return group;
      };

      if (Array.isArray(safeClone.primary)) {
        safeClone.primary = safeClone.primary.map(cleanGroup);
      }
      if (Array.isArray(safeClone.secondary)) {
        safeClone.secondary = safeClone.secondary.map(cleanGroup);
      }
      return safeClone;
    };

    // Determine which API to call - now single general-dropdown API for both KPIs and params
    // IMPORTANT: Include Theoretical Yield in the check so API is called even if ONLY Theoretical Yield is selected
    const shouldCallAPI =
      (kpisWithoutIrradianceAndTheoretical.primary.kpi.length > 0 ||
        kpisWithoutIrradianceAndTheoretical.primary.params.length > 0 ||
        primaryHasTheoretical) ||
      (kpisWithoutIrradianceAndTheoretical.secondary.kpi.length > 0 ||
        kpisWithoutIrradianceAndTheoretical.secondary.params.length > 0 ||
        secondaryHasTheoretical);


    let api1Data = null;
    let theoreticalYieldData = null; // kept for mergeApiData signature but will be null
    let irradianceData = null;

    try {
      // Call general-dropdown API (handles KPIs, params and Irradiance together)
      if (shouldCallAPI) {
        const payloadWithoutTheoretical = createPayloadWithoutTheoretical(payload);
        const apiPayload = liveToggle
          ? {
            kpitoggle: true,
            resolution: "5 Mins",
            primary: payloadWithoutTheoretical?.primary ?? [],
            secondary: payloadWithoutTheoretical?.secondary ?? [],
          }
          : payloadWithoutTheoretical;

        // Use live endpoint when in live mode but keep payload identical
        const apiEndpoint = liveToggle
          ? `${config.BASE_URL}general-dropdown/real`
          : `${config.BASE_URL}general-dropdown`;

        const response1 = await fetch(apiEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(apiPayload),
          signal,
        });

        if (response1.ok) {
          api1Data = await response1.json();
        }
      }

      // NOTE: Theoretical Yield is no longer requested via a separate API call.
      // It is moved into `params` by `buildPayload` and therefore included in the
      // main `general-dropdown` API request above.

      // NOTE: Irradiance is now requested as part of the main general-dropdown call above.
      // No separate irradiance API call is made.

      // Merge data from all APIs and return with raw response
      const mergedData = mergeApiData(api1Data, null, selections, theoreticalYieldData, irradianceData);

      // Store raw API responses for export
      mergedData.rawResponses = {
        api1Data,
        theoreticalYieldData,
        irradianceData
      };

      // Return merged data with raw API responses attached for export
      const result = {
        ...mergedData,
        rawResponses: {
          api1Data,
          theoreticalYieldData,
          irradianceData
        }
      };

      return result;
    } catch (error) {
      if (error.name === "AbortError") {
        throw error;
      }
      console.error("Error in conditional API calls:", error);
      return null;
    }
  };

  const mergeApiData = (api1Data, api2Data = null, selections, theoreticalYieldData = null, irradianceData = null) => {
    // Helper: unwrap common response wrappers and return normalized shape
    const normalize = (raw) => {
      if (!raw)
        return { primary: [], secondary: [], primaryKpi: {}, secondaryKpi: {} };

      const body = raw.data || raw;

      const primary =
        body.primary ||
        body.primaryChart ||
        body.primary_chart ||
        body.charts?.primary ||
        body.data?.primary ||
        [];
      const secondary =
        body.secondary ||
        body.secondaryChart ||
        body.secondary_chart ||
        body.charts?.secondary ||
        body.data?.secondary ||
        [];

      const primaryKpi =
        body.primaryKpi ||
        body.primary_kpis ||
        raw.primaryKpi ||
        raw.primary_kpis ||
        body.kpis?.primary ||
        (body.kpis && body.kpis.primary) ||
        body.primaryData ||
        {};
      const secondaryKpi =
        body.secondaryKpi ||
        body.secondary_kpis ||
        raw.secondaryKpi ||
        raw.secondary_kpis ||
        body.kpis?.secondary ||
        body.secondaryData ||
        {};

      return {
        primary: Array.isArray(primary) ? primary : [],
        secondary: Array.isArray(secondary) ? secondary : [],
        primaryKpi:
          typeof primaryKpi === "object" && primaryKpi ? primaryKpi : {},
        secondaryKpi:
          typeof secondaryKpi === "object" && secondaryKpi ? secondaryKpi : {},
      };
    };

    const n1 = normalize(api1Data);
    const n2 = normalize(api2Data);
    const nTheoretical = theoreticalYieldData ? normalize(theoreticalYieldData) : { primary: [], secondary: [], primaryKpi: {}, secondaryKpi: {} };
    const nIrradiance = irradianceData ? normalize(irradianceData) : { primary: [], secondary: [], primaryKpi: {}, secondaryKpi: {} };

    const result = {
      primary: [...(n1.primary || []), ...(n2.primary || []), ...(nTheoretical.primary || []), ...(nIrradiance.primary || [])],
      secondary: [...(n1.secondary || []), ...(n2.secondary || []), ...(nTheoretical.secondary || []), ...(nIrradiance.secondary || [])],
      primaryKpi: { ...(n1.primaryKpi || {}), ...(n2.primaryKpi || {}), ...(nTheoretical.primaryKpi || {}), ...(nIrradiance.primaryKpi || {}) },
      secondaryKpi: { ...(n1.secondaryKpi || {}), ...(n2.secondaryKpi || {}), ...(nTheoretical.secondaryKpi || {}), ...(nIrradiance.secondaryKpi || {}) },
    };

    console.debug("mergeApiData -> normalized result lengths", {
      primary: result.primary.length,
      secondary: result.secondary.length,
      primaryKpiKeys: Object.keys(result.primaryKpi || {}).length,
      secondaryKpiKeys: Object.keys(result.secondaryKpi || {}).length,
    });

    return result;
  };

  // Helper: normalize a plant object returned by backend into series array
  const normalizePlantSeries = (plantObj) => {
    const series = [];
    const pdata = plantObj.data;
    const level = plantObj.level; // Get the level from plant object
    if (!pdata) return series;

    // Case: pdata is an object with KPI keys mapping to arrays
    if (typeof pdata === "object" && !Array.isArray(pdata)) {
      // Determine a label to show in legend: prefer explicit label/device id over plant name
      const labelPart =
        plantObj.label ||
        (plantObj.deviceIds && plantObj.deviceIds[0]) ||
        plantObj.inverterId ||
        plantObj.plant ||
        "";

      Object.keys(pdata).forEach((k) => {
        const values = pdata[k] || [];
        if (Array.isArray(values) && values.length > 0) {
          const paramName = String(k);
          const paramLabel = labelPart
            ? `${labelPart}_${paramName}`
            : paramName;
          series.push({ param: paramLabel, values });
        }
      });
      return series;
    }

    // Case: pdata is an array of timestamped rows
    if (Array.isArray(pdata) && pdata.length > 0) {
      const first = pdata[0] || {};
      // Determine KPI keys by excluding common timestamp/label fields
      const excluded = new Set([
        "timestamp",
        "time",
        "date",
        "Plant",
        "plant",
        "inverterId",
        "mpptId",
        "pvId",
        "level",
        "label",
        "deviceIds",
      ]);
      const sampleKeys = Object.keys(first || {});
      const kpiKeys = sampleKeys.filter((k) => !excluded.has(k));

      kpiKeys.forEach((k) => {
        const paramName =
          k === "specific_yield"
            ? "Specific Yield (kWh/kWp)"
            : k === "performance_ratio"
              ? "Performance Ratio (%)"
              : k === "deviation"
                ? "Deviation"
                : k === "power"
                  ? "Rated Capacity (kWp)"
                  : k === "production"
                    ? "Active Power (kW)"
                    : k === "irradiance"
                      ? "Irradiance (kW/m²)"
                      : k === "suppression"
                        ? "Suppression (kWh)"
                        : k === "wapda_power"
                          ? "Wapda Power (kW)"
                          : k;

        const values = pdata
          .map((row) => ({
            time: row.timestamp || row.time || row.date,
            value: row[k] === null || row[k] === undefined ? 0 : Number(row[k]),
            label: row.label || plantObj.label || plantObj.plant || "",
            level:
              level ||
              plantObj.level ||
              (plantObj.deviceIds ? "INVERTER" : "PLANT"), // Include level in the data points
          }))
          .filter((pt) => pt.time !== undefined && pt.time !== null);

        // Prefer the label from the row (which often contains plant_device) otherwise fall back
        const labelPart =
          (first && first.label) ||
          plantObj.label ||
          (plantObj.deviceIds && plantObj.deviceIds[0]) ||
          plantObj.inverterId ||
          plantObj.plant ||
          "";
        const paramLabel = labelPart ? `${labelPart}_${paramName}` : paramName;
        series.push({ param: paramLabel, values });
      });

      return series;
    }

    return series;
  };

  // Convert various backend shapes into the chart-expected array of {id, series}
  const convertBackendShapeToChartArray = (arr) => {
    if (!Array.isArray(arr)) return [];
    const out = [];

    arr.forEach((item) => {
      if (!item) return;

      // If already in expected shape -> try to normalize series param to use device/row label when available
      if (Array.isArray(item.series)) {
        const seriesVals = item.series.map((s) => {
          const originalParam = s.param || s.kpi || s.type || "Data";
          // Try to get a label from the series values or item
          const labelFromValue =
            Array.isArray(s.values) && s.values.length > 0 && s.values[0].label;
          const labelPart =
            labelFromValue ||
            item.label ||
            item.plant ||
            (item.deviceIds && item.deviceIds[0]) ||
            item.id ||
            "";
          // If originalParam already contains labelPart, keep it
          const param =
            labelPart && String(originalParam).startsWith(labelPart)
              ? originalParam
              : labelPart
                ? `${labelPart}_${originalParam}`
                : originalParam;
          return { ...s, param };
        });
        out.push({
          id: item.id || item.label || item.plant || "unknown",
          series: seriesVals,
        });
        return;
      }

      // Some responses return top-level plants array inside each item
      if (Array.isArray(item.plants) && item.plants.length > 0) {
        item.plants.forEach((p) => {
          const series = normalizePlantSeries(p);
          const id =
            [p.inverterId, p.mpptId, p.pvId].filter(Boolean).join("_") ||
            p.plant ||
            (p.deviceIds && p.deviceIds[0]) ||
            "unknown";
          if (series.length) out.push({ id, series });
        });
        return;
      }

      // If item itself is a plant-like object with data
      if (
        item.data &&
        (Array.isArray(item.data) || typeof item.data === "object")
      ) {
        const series = normalizePlantSeries(item);
        const id =
          [item.inverterId, item.mpptId, item.pvId].filter(Boolean).join("_") ||
          item.plant ||
          (item.deviceIds && item.deviceIds[0]) ||
          item.label ||
          "unknown";
        if (series.length) out.push({ id, series });
        return;
      }

      // Fallback: ignore unknown shapes but log for debugging
      console.warn(
        "convertBackendShapeToChartArray: skipping unknown chart item shape",
        item
      );
    });

    return out;
  };

  // =================extract a Irradiance kpi data =====================
  const extractIrradianceData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    // Loop through all plants (top-level keys)
    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData.Irradiance)) return;

      // Loop through Irradiance array for this plant
      plantData.Irradiance.forEach((item) => {
        if (!Array.isArray(item.allDates)) return;

        item.allDates.forEach((entry) => {
          result.push({
            label: `${plantKey}_Irradiance (kW/m²)`,
            interval: entry.interval,
            totalRadiation: entry.totalRadiation,
          });
        });
      });
    });

    return result;
  };

  // =================Extract power kpi data =====================
  const extractPowerData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    const deviceType =
      selections?.deviceType && selections.deviceType.length > 0
        ? selections.deviceType[0].toLowerCase()
        : "plant";

    const selectedInverters = Array.isArray(selections?.inverters)
      ? selections.inverters.map((v) => v.toLowerCase())
      : [];

    const isSelected = (label) => {
      if (selectedInverters.length === 0) return true;
      const lowerLabel = label.toLowerCase();

      // Hierarchical match (so "sn_mppt" also matches deeper "sn_mppt_pv")
      return selectedInverters.some((sel) => lowerLabel.includes(sel));
    };

    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData.Power)) return;

      plantData.Power.forEach((powerItem) => {
        const interval = powerItem.interval || null;

        // --- PLANT LEVEL ---
        if (deviceType === "plant") {
          result.push({
            label: `${plantKey}_Plant`,
            interval,
            value: powerItem.PlantCapacity || 0,
          });
        }

        // --- INVERTER LEVEL ---
        else if (deviceType === "inverter" && Array.isArray(powerItem.SNs)) {
          powerItem.SNs.forEach((snItem) => {
            const label = `${plantKey}_${snItem.sn}`;
            if (isSelected(snItem.sn)) {
              result.push({
                label,
                interval,
                value: snItem.SNCapacity || 0,
              });
            }
          });
        }

        // --- MPPT LEVEL ---
        else if (deviceType === "mppt" && Array.isArray(powerItem.SNs)) {
          powerItem.SNs.forEach((snItem) => {
            if (!Array.isArray(snItem.MPPTs)) return;
            snItem.MPPTs.forEach((mpptItem) => {
              const mpptLabel = `${snItem.sn}_${mpptItem.MPPT}`;
              const label = `${plantKey}_${mpptLabel}`;
              if (isSelected(mpptLabel)) {
                result.push({
                  label,
                  interval,
                  value: mpptItem.MPPTCapacity || 0,
                });
              }
            });
          });
        }

        // --- PV LEVEL ---
        else if (deviceType === "pv" && Array.isArray(powerItem.SNs)) {
          powerItem.SNs.forEach((snItem) => {
            if (!Array.isArray(snItem.MPPTs)) return;

            snItem.MPPTs.forEach((mpptItem) => {
              if (!Array.isArray(mpptItem.Strings)) return;

              mpptItem.Strings.forEach((stringItem) => {
                const pvLabel = `${snItem.sn}_${mpptItem.MPPT}_${stringItem.String}`;
                const label = `${plantKey}_${pvLabel}`;

                if (isSelected(pvLabel)) {
                  result.push({
                    label,
                    interval,
                    value: stringItem.Watt ?? 0,
                  });
                }
              });
            });
          });
        }
      });
    });

    return result;
  };

  // =================Extract production kpi data =====================
  const extractProductionData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    const deviceType =
      selections?.deviceType && selections.deviceType.length > 0
        ? selections.deviceType[0].toLowerCase()
        : "plant";

    const selectedInverters = Array.isArray(selections?.inverters)
      ? selections.inverters.map((v) => v.toLowerCase())
      : [];

    // Helper: check if a given hierarchy (inverter/mppt/pv) is selected
    const isSelected = (sn, mppt = null, pv = null) => {
      if (selectedInverters.length === 0) return true;
      const fullId = [sn, mppt, pv].filter(Boolean).join("_").toLowerCase();
      return selectedInverters.some((sel) => sel === fullId);
    };

    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData.Production)) return;

      plantData.Production.forEach((prodItem) => {
        const interval = prodItem.interval || null;
        (prodItem.Plants || []).forEach((plantObj) => {
          const plantName = plantObj.Plant || plantKey;

          // 🏢 PLANT LEVEL
          if (deviceType === "plant") {
            result.push({
              label: `${plantName}_Active Power(kW)`,
              interval,
              value: plantObj.totalProduction ?? 0,
            });
          }

          // ⚡ INVERTER LEVEL
          else if (deviceType === "inverter" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              const snLabel = `${plantName}_${snItem.sn}_Active Power(kW)`;
              if (isSelected(snItem.sn)) {
                result.push({
                  label: snLabel,
                  interval,
                  value: snItem.totalProduction ?? 0,
                });
              }
            });
          }

          // 🔋 MPPT LEVEL
          else if (deviceType === "mppt" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              if (!Array.isArray(snItem.MPPTs)) return;
              snItem.MPPTs.forEach((mpptItem) => {
                const mpptId = `${snItem.sn}_${mpptItem.MPPT}`;
                if (isSelected(snItem.sn, mpptItem.MPPT)) {
                  result.push({
                    label: `${plantName}_${mpptId}_Active Power(kW)`,
                    interval,
                    value: mpptItem.totalProduction ?? 0,
                  });
                }
              });
            });
          }

          // ☀️ PV LEVEL
          else if (deviceType === "pv" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              if (!Array.isArray(snItem.MPPTs)) return;
              snItem.MPPTs.forEach((mpptItem) => {
                if (!Array.isArray(mpptItem.Strings)) return;
                mpptItem.Strings.forEach((stringItem) => {
                  const pvId = `${snItem.sn}_${mpptItem.MPPT}_${stringItem.String}`;
                  if (isSelected(snItem.sn, mpptItem.MPPT, stringItem.String)) {
                    result.push({
                      label: `${plantName}_${pvId}_Active Power (kW)`,
                      interval,
                      value: stringItem.production ?? 0,
                    });
                  }
                });
              });
            });
          }
        });
      });
    });

    return result;
  };

  // =================Extract Specific Yield Data =====================
  const extractSpecificYieldData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    const deviceType =
      selections?.deviceType && selections.deviceType.length > 0
        ? selections.deviceType[0].toLowerCase()
        : "plant";

    const selectedInverters = Array.isArray(selections?.inverters)
      ? selections.inverters.map((v) => v.toLowerCase())
      : [];

    // Helper to check if a given inverter/mppt/pv is selected
    const isSelected = (sn, mppt = null, pv = null) => {
      if (selectedInverters.length === 0) return true;
      const fullId = [sn, mppt, pv].filter(Boolean).join("_").toLowerCase();
      return selectedInverters.some((sel) => sel === fullId);
    };

    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData.SpecificYield)) return;

      plantData.SpecificYield.forEach((yieldItem) => {
        const interval = yieldItem.interval || null;
        (yieldItem.Plants || []).forEach((plantObj) => {
          const plantName = plantObj.Plant || plantKey;

          // 🏢 PLANT LEVEL
          if (deviceType === "plant") {
            result.push({
              label: `${plantName}_Specific Yield (kWh/kWp)`,
              interval,
              value: plantObj.specificYield ?? 0,
            });
          }

          // ⚡ INVERTER LEVEL
          else if (deviceType === "inverter" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              if (isSelected(snItem.sn)) {
                result.push({
                  label: `${plantName}_${snItem.sn}_Specific Yield (kWh/kWp)`,
                  interval,
                  value: snItem.specificYield ?? 0,
                });
              }
            });
          }

          // 🔋 MPPT LEVEL
          else if (deviceType === "mppt" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              (snItem.MPPTs || []).forEach((mpptItem) => {
                if (isSelected(snItem.sn, mpptItem.MPPT)) {
                  result.push({
                    label: `${plantName}_${snItem.sn}_${mpptItem.MPPT}_Specific Yield (kWh/kWp)`,
                    interval,
                    value: mpptItem.specificYield ?? 0,
                  });
                }
              });
            });
          }

          // ☀️ PV LEVEL (Strings)
          else if (deviceType === "pv" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              (snItem.MPPTs || []).forEach((mpptItem) => {
                (mpptItem.Strings || []).forEach((stringItem) => {
                  if (isSelected(snItem.sn, mpptItem.MPPT, stringItem.String)) {
                    result.push({
                      label: `${plantName}_${snItem.sn}_${mpptItem.MPPT}_${stringItem.String}_Specific Yield (kWh/kWp)`,
                      interval,
                      value: stringItem.specificYield ?? 0,
                    });
                  }
                });
              });
            });
          }
        });
      });
    });

    return result;
  };

  // =================Extract performace ration data =====================
  const extractPerformanceRatioData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    const deviceType =
      selections?.deviceType && selections.deviceType.length > 0
        ? selections.deviceType[0].toLowerCase()
        : "plant";

    const selectedInverters = Array.isArray(selections?.inverters)
      ? selections.inverters.map((v) => v.toLowerCase())
      : [];

    // Helper to check if a given inverter/mppt/pv is selected
    const isSelected = (sn, mppt = null, pv = null) => {
      if (selectedInverters.length === 0) return true;
      const fullId = [sn, mppt, pv].filter(Boolean).join("_").toLowerCase();
      return selectedInverters.some((sel) => sel === fullId);
    };

    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData.PerformanceRatio)) return;

      plantData.PerformanceRatio.forEach((ratioItem) => {
        const interval = ratioItem.interval || null;
        (ratioItem.Plants || []).forEach((plantObj) => {
          const plantName = plantObj.Plant || plantKey;

          // 🏢 PLANT LEVEL
          if (deviceType === "plant") {
            result.push({
              label: `${plantName}_Performance Ratio (%)`,
              interval,
              value: plantObj.performanceRatio ?? 0,
            });
          }

          // ⚡ INVERTER LEVEL
          else if (deviceType === "inverter" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              if (isSelected(snItem.sn)) {
                result.push({
                  label: `${plantName}_${snItem.sn}_Performance Ratio (%)`,
                  interval,
                  value: snItem.performanceRatio ?? 0,
                });
              }
            });
          }

          // 🔋 MPPT LEVEL
          else if (deviceType === "mppt" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              (snItem.MPPTs || []).forEach((mpptItem) => {
                if (isSelected(snItem.sn, mpptItem.MPPT)) {
                  result.push({
                    label: `${plantName}_${snItem.sn}_${mpptItem.MPPT}_Performance Ratio`,
                    interval,
                    value: mpptItem.performanceRatio ?? 0,
                  });
                }
              });
            });
          }

          // ☀️ PV LEVEL (Strings)
          else if (deviceType === "pv" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              (snItem.MPPTs || []).forEach((mpptItem) => {
                (mpptItem.Strings || []).forEach((stringItem) => {
                  if (isSelected(snItem.sn, mpptItem.MPPT, stringItem.String)) {
                    result.push({
                      label: `${plantName}_${snItem.sn}_${mpptItem.MPPT}_${stringItem.String}_Performance Ratio`,
                      interval,
                      value: stringItem.performanceRatio ?? 0,
                    });
                  }
                });
              });
            });
          }
        });
      });
    });

    return result;
  };

  // =================Extract Theoretical Yield Data =====================
  const extractTheoreticalYieldData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    const deviceType =
      selections?.deviceType && selections.deviceType.length > 0
        ? selections.deviceType[0].toLowerCase()
        : "plant";

    const selectedInverters = Array.isArray(selections?.inverters)
      ? selections.inverters.map((v) => v.toLowerCase())
      : [];

    const isSelected = (sn, mppt = null, pv = null) => {
      if (selectedInverters.length === 0) return true;
      const fullId = [sn, mppt, pv].filter(Boolean).join("_").toLowerCase();
      return selectedInverters.some((sel) => sel === fullId);
    };

    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData["THEORETICAL YIELD"])) return;

      plantData["THEORETICAL YIELD"].forEach((yieldItem) => {
        const label = yieldItem.label || yieldItem.time || yieldItem.timestamp || "";
        const value = yieldItem.value || yieldItem["THEORETICAL YIELD"] || 0;
        const time = yieldItem.timestamp || yieldItem.time || label;

        // For plant-level: include all. For device-level: filter by selected.
        if (deviceType === "plant" || isSelected(yieldItem.sn)) {
          result.push({
            time,
            value: parseFloat(value) || 0,
            label: label || plantKey,
            plant: plantKey,
          });
        }
      });
    });

    return result;
  };

  // =================Extract Deviation data=====================
  const extractDeviationData = (apiResponse, selections) => {
    const result = [];

    if (!apiResponse || typeof apiResponse !== "object") return result;

    const deviceType =
      selections?.deviceType && selections.deviceType.length > 0
        ? selections.deviceType[0].toLowerCase()
        : "plant";

    const selectedInverters = Array.isArray(selections?.inverters)
      ? selections.inverters.map((v) => v.toLowerCase())
      : [];

    const isSelected = (sn, mppt = null, pv = null) => {
      if (selectedInverters.length === 0) return true;
      const fullId = [sn, mppt, pv].filter(Boolean).join("_").toLowerCase();
      return selectedInverters.some((sel) => sel === fullId);
    };

    Object.keys(apiResponse).forEach((plantKey) => {
      const plantData = apiResponse[plantKey];
      if (!plantData || !Array.isArray(plantData.Deviation)) return;

      plantData.Deviation.forEach((deviationItem) => {
        const interval = deviationItem.interval || null;
        (deviationItem.Plants || []).forEach((plantObj) => {
          const plantName = plantObj.Plant || plantKey;

          // 🏢 PLANT LEVEL
          if (deviceType === "plant") {
            result.push({
              label: `${plantName}_Deviation`,
              interval,
              value: plantObj.deviation ?? 0,
            });
          }

          // ⚡ INVERTER LEVEL
          else if (deviceType === "inverter" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              if (isSelected(snItem.sn)) {
                result.push({
                  label: `${plantName}_${snItem.sn}_Deviation`,
                  interval,
                  value: snItem.deviation ?? 0,
                });
              }
            });
          }

          // 🔋 MPPT LEVEL
          else if (deviceType === "mppt" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              (snItem.MPPTs || []).forEach((mpptItem) => {
                if (isSelected(snItem.sn, mpptItem.MPPT)) {
                  result.push({
                    label: `${plantName}_${snItem.sn}_${mpptItem.MPPT}_Deviation`,
                    interval,
                    value: mpptItem.deviation ?? 0,
                  });
                }
              });
            });
          }

          // ☀️ PV LEVEL
          else if (deviceType === "pv" && Array.isArray(plantObj.SNs)) {
            plantObj.SNs.forEach((snItem) => {
              (snItem.MPPTs || []).forEach((mpptItem) => {
                (mpptItem.Strings || []).forEach((stringItem) => {
                  if (isSelected(snItem.sn, mpptItem.MPPT, stringItem.String)) {
                    result.push({
                      label: `${plantName}_${snItem.sn}_${mpptItem.MPPT}_${stringItem.String}_Deviation`,
                      interval,
                      value: stringItem.deviation ?? 0,
                    });
                  }
                });
              });
            });
          }
        });
      });
    });

    return result;
  };

  // ==========Toggle handler with cleanup=============
  // ==========Toggle handler with cleanup=============
  const handleLiveToggle = () => {
    // Complete cleanup when toggling
    completeCleanup();

    setLiveToggle((prev) => !prev);
    setHasUserGenerated(false);

    // Reset KPI selections when toggling live mode
    setSelections((prev) => ({
      primary: {
        ...prev.primary,
        kpi: [],
      },
      secondary: {
        ...prev.secondary,
        kpi: [],
      },
    }));

    setResolution("5 Mins");
  };

  const handleGenerateClick = async () => {
    // COMPLETE CLEANUP before starting fresh
    completeCleanup();

    setLoading(true);
    setHasUserGenerated(true);

    // Reset all data states
    setPrimarySuppressionData({});
    setSecondarySuppressionData({});
    setPrimaryPredictedPowerData({});
    setSecondaryPredictedPowerData({});
    setPrimaryChartData([]);
    setSecondaryChartData([]);
    // Reset all KPI data states
    setPrirmaryIrradianceKpi([]);
    setSecondaryIrradianceKpi([]);
    setPrirmaryPowerKpi([]);
    setSecondaryPowerKpi([]);
    setPrirmarySpecificYieldKpi([]);
    setSecondarySpecificYieldKpi([]);
    setPrirmaryPerformanceRationKpi([]);
    setSecondaryPerformanceRationKpi([]);
    setPrirmaryDeviationKpi([]);
    setSecondaryDeviationKpi([]);
    setPrimaryProductionData([]);
    setSecondaryProductionData([]);
    // Reset Theoretical Yield KPI states
    setPrirmaryTheoreticalYieldKpi([]);
    setSecondaryTheoreticalYieldKpi([]);

    try {
      // Create new abort controller for this request
      abortControllerRef.current = new AbortController();

      // --- Clean KPI Selections ---
      const filterKpiParams = (selections) => {
        const kpiKeys = Object.keys(kpiValueMap);
        return {
          ...selections,
          primary: {
            ...selections.primary,
            params: selections.primary.params.filter(
              (param) => !kpiKeys.includes(param)
            ),
            kpi: [
              ...selections.primary.kpi,
              ...selections.primary.params.filter((param) =>
                kpiKeys.includes(param)
              ),
            ],
          },
          secondary: {
            ...selections.secondary,
            params: selections.secondary.params.filter(
              (param) => !kpiKeys.includes(param)
            ),
            kpi: [
              ...selections.secondary.kpi,
              ...selections.secondary.params.filter((param) =>
                kpiKeys.includes(param)
              ),
            ],
          },
        };
      };

      const filteredSelections = filterKpiParams(selections);
      const { primary, secondary } = filteredSelections;

      const primaryPlantName = primary.plant[0];
      const secondaryPlantName = secondary.plant[0];
      const kpiStartDate = formatDate(startDate);
      const kpiEndDate = formatDate(endDate);

      // Clean KPI arrays
      const cleanPrimaryKpis = (primary.kpi || []).filter(
        (k) => typeof k === "string" && k.trim() !== "" && k !== null
      );
      const cleanSecondaryKpis = (secondary.kpi || []).filter(
        (k) => typeof k === "string" && k.trim() !== "" && k !== null
      );

      // Build payload for conditional API calls
      const hasDeviceData =
        (primary.params.length > 0 &&
          primary.deviceType[0] &&
          primary.deviceType[0] !== "plant") ||
        (secondary.params.length > 0 &&
          secondary.deviceType[0] &&
          secondary.deviceType[0] !== "plant");

      const shouldFetch =
        cleanPrimaryKpis.length > 0 ||
        cleanSecondaryKpis.length > 0 ||
        hasDeviceData;

      let combinedResult = null;

      if (shouldFetch) {
        const payload = buildPayload(filteredSelections, { live: liveToggle });

        // Use the new conditional API calling function with abort signal
        combinedResult = await fetchConditionalData(
          payload,
          filteredSelections,
          abortControllerRef.current.signal
        );

        if (combinedResult) {
          // Set chart data from combined result
          setPrimaryChartData(combinedResult.primary || []);
          setSecondaryChartData(combinedResult.secondary || []);

          // Store combined result data for export functionality
          setCombinedResultData(combinedResult);

          // Store raw API responses for export functionality
          if (combinedResult.rawResponses) {
            console.log("✅ Setting rawApiResponse with:", combinedResult.rawResponses);
            setRawApiResponse(combinedResult.rawResponses);
          }

          // Extract KPI responses for further processing
          const primaryKpiResponse = combinedResult.primaryKpi || {};
          const secondaryKpiResponse = combinedResult.secondaryKpi || {};

          // Process KPI data extraction (keep your existing extraction logic)
          await processKpiData(
            cleanPrimaryKpis,
            cleanSecondaryKpis,
            primaryKpiResponse,
            secondaryKpiResponse,
            primary,
            secondary
          );
        }
      }

      // Handle suppression data separately
      // const fetchPrimarySuppression =
      //   primary.deviceType[0] === "plant" &&
      //   cleanPrimaryKpis.includes("Suppression");
      // const fetchSecondarySuppression =
      //   secondary.deviceType[0] === "plant" &&
      //   cleanSecondaryKpis.includes("Suppression");

      const primaryHasSuppression = selections.primary.kpi.includes("Suppression");
      const primaryHasPredictedPower = selections.primary.kpi.includes("PredictedPower");
      const secondaryHasSuppression = selections.secondary.kpi.includes("Suppression");
      const secondaryHasPredictedPower = selections.secondary.kpi.includes("PredictedPower");


      // const fetchPrimarySuppression =
      //   primary.deviceType[0] === "plant" &&
      //   (cleanPrimaryKpis.includes("Suppression") ||
      //     cleanPrimaryKpis.includes("PredictedPower"));
      // const fetchSecondarySuppression =
      //   secondary.deviceType[0] === "plant" &&
      //   (cleanSecondaryKpis.includes("Suppression") ||
      //     cleanSecondaryKpis.includes("PredictedPower"));

      // if (fetchPrimarySuppression || fetchSecondarySuppression) {
      //   await fetchSuppresssionData(
      //     fetchPrimarySuppression,
      //     fetchSecondarySuppression,
      //     abortControllerRef.current.signal
      //   );
      // }

      const fetchPrimarySuppression =
        primary.deviceType[0] === "plant" &&
        (primaryHasSuppression || primaryHasPredictedPower);
      const fetchSecondarySuppression =
        secondary.deviceType[0] === "plant" &&
        (secondaryHasSuppression || secondaryHasPredictedPower);

      if (fetchPrimarySuppression || fetchSecondarySuppression) {
        const suppressionResponse = await fetchSuppresssionData(
          fetchPrimarySuppression,
          fetchSecondarySuppression,
          abortControllerRef.current.signal
        );
        // ✅ Store suppression data in rawApiResponse for export
        if (suppressionResponse) {
          setRawApiResponse((prev) => ({
            ...prev,
            suppressionData: suppressionResponse,
          }));
        }
      }

      // Interval creation is handled centrally inside the live-mode useEffect.
      // We avoid creating an interval here to prevent duplicate simultaneous
      // API calls (one from manual generation and one from the auto-refresh).
    } catch (error) {
      if (error.name === "AbortError") {
        // console.log("🛑 Generation was cancelled");
        return;
      }
      console.error("Error generating data:", error);
    } finally {
      setLoading(false);
      // Clear the abort controller after request completes
      if (abortControllerRef.current) {
        abortControllerRef.current = null;
      }
    }
  };

  const processKpiData = async (
    cleanPrimaryKpis,
    cleanSecondaryKpis,
    primaryKpiResponse,
    secondaryKpiResponse,
    primary,
    secondary
  ) => {
    // Power KPI
    if (cleanPrimaryKpis.includes("Power")) {
      const primaryPower = extractPowerData(primaryKpiResponse, primary);
      setPrirmaryPowerKpi(primaryPower);
    } else setPrirmaryPowerKpi([]);

    if (cleanSecondaryKpis.includes("Power")) {
      const secondaryPower = extractPowerData(secondaryKpiResponse, secondary);
      setSecondaryPowerKpi(secondaryPower);
    } else setSecondaryPowerKpi([]);

    // Irradiance KPI
    if (cleanPrimaryKpis.includes("Irradiance")) {
      const primaryIrradiance = extractIrradianceData(primaryKpiResponse);
      setPrirmaryIrradianceKpi(primaryIrradiance);
    } else setPrirmaryIrradianceKpi([]);

    if (cleanSecondaryKpis.includes("Irradiance")) {
      const secondaryIrradiance = extractIrradianceData(secondaryKpiResponse);
      setSecondaryIrradianceKpi(secondaryIrradiance);
    } else setSecondaryIrradianceKpi([]);

    // Production KPI
    if (cleanPrimaryKpis.includes("Production")) {
      const primaryProduction = extractProductionData(
        primaryKpiResponse,
        primary
      );
      setPrimaryProductionData(primaryProduction);
    } else setPrimaryProductionData([]);

    if (cleanSecondaryKpis.includes("Production")) {
      const secondaryProduction = extractProductionData(
        secondaryKpiResponse,
        secondary
      );
      setSecondaryProductionData(secondaryProduction);
    } else setSecondaryProductionData([]);

    // Specific Yield KPI
    if (cleanPrimaryKpis.includes("SpecificYield")) {
      const primarySpecificYield = extractSpecificYieldData(
        primaryKpiResponse,
        primary
      );
      setPrirmarySpecificYieldKpi(primarySpecificYield);
    } else setPrirmarySpecificYieldKpi([]);

    if (cleanSecondaryKpis.includes("SpecificYield")) {
      const secondarySpecificYield = extractSpecificYieldData(
        secondaryKpiResponse,
        secondary
      );
      setSecondarySpecificYieldKpi(secondarySpecificYield);
    } else setSecondarySpecificYieldKpi([]);

    // Performance Ratio KPI
    if (cleanPrimaryKpis.includes("PerformanceRatio")) {
      const primaryPerformanceRatio = extractPerformanceRatioData(
        primaryKpiResponse,
        primary
      );
      setPrirmaryPerformanceRationKpi(primaryPerformanceRatio);
    } else setPrirmaryPerformanceRationKpi([]);

    if (cleanSecondaryKpis.includes("PerformanceRatio")) {
      const secondaryPerformanceRatio = extractPerformanceRatioData(
        secondaryKpiResponse,
        secondary
      );
      setSecondaryPerformanceRationKpi(secondaryPerformanceRatio);
    } else setSecondaryPerformanceRationKpi([]);

    // Deviation KPI
    if (cleanPrimaryKpis.includes("Deviation")) {
      const primaryDeviation = extractDeviationData(
        primaryKpiResponse,
        primary
      );
      setPrirmaryDeviationKpi(primaryDeviation);
    } else setPrirmaryDeviationKpi([]);

    if (cleanSecondaryKpis.includes("Deviation")) {
      const secondaryDeviation = extractDeviationData(
        secondaryKpiResponse,
        secondary
      );
      setSecondaryDeviationKpi(secondaryDeviation);
    } else setSecondaryDeviationKpi([]);

    // Theoretical Yield KPI
    if (cleanPrimaryKpis.includes("Theoretical Yield")) {
      const primaryTheoreticalYield = extractTheoreticalYieldData(
        primaryKpiResponse,
        primary
      );
      setPrirmaryTheoreticalYieldKpi(primaryTheoreticalYield);
    } else setPrirmaryTheoreticalYieldKpi([]);

    if (cleanSecondaryKpis.includes("Theoretical Yield")) {
      const secondaryTheoreticalYield = extractTheoreticalYieldData(
        secondaryKpiResponse,
        secondary
      );
      setSecondaryTheoreticalYieldKpi(secondaryTheoreticalYield);
    } else setSecondaryTheoreticalYieldKpi([]);
  };

  // ============call list api according to location===============
  useEffect(() => {
    if (!primaylistPayload) return;
    const getPrimaryList = async () => {
      const result = await fetchDropdownList(primaylistPayload);
      setPrimaryDropdownList(result);
    };

    getPrimaryList();
  }, [primaylistPayload]);
  useEffect(() => {
    if (!secondaryPayload) return;
    const getSecondaryList = async () => {
      const result = await fetchDropdownList(secondaryPayload);
      setSecondaryDropdownList(result);
    };

    getSecondaryList();
  }, [secondaryPayload]);

  // Chart effects hook
  const isCategoryResolution = ["week", "quarter", "halfyear"].includes(
    resolution?.toLowerCase?.()
  );

  // Helper function to get full label with units from dropdown options
  const getFullLabelWithUnits = (values, dropdownData) => {
    if (!values || values.length === 0) return "";

    const labels = values.map(value => {
      // First check if it's a KPI from kpiOptions
      const kpiOption = kpiOptions.find(opt => opt.value === value);
      if (kpiOption) return kpiOption.label;

      // Then check if it's a parameter from dropdown
      const paramOption = dropdownData?.getParameters?.find(opt => opt.value === value);
      if (paramOption) return paramOption.label;

      // Fallback to the value itself
      return value;
    });

    return labels.join(", ");
  };

  //===========================Chart===========================

  useLayoutEffect(() => {
    // Only render the chart after user explicitly clicked "Generate"
    // and API data has been fetched. This prevents dropdown selections
    // from re-creating the chart on every change.
    if (!hasUserGenerated) return;

    if (chartRef.current) chartRef.current.innerHTML = "";

    // Debug incoming state used to render chart
    try {
      console.debug("Chart effect - primaryChartData:", {
        length: Array.isArray(primaryChartData) ? primaryChartData.length : 0,
        sample: primaryChartData && primaryChartData[0],
      });
      console.debug("Chart effect - secondaryChartData:", {
        length: Array.isArray(secondaryChartData)
          ? secondaryChartData.length
          : 0,
        sample: secondaryChartData && secondaryChartData[0],
      });
      console.debug("Chart effect - powerKpi sample:", {
        primaryPower: prirmaryPowerKpi && prirmaryPowerKpi[0],
        secondaryPower: secondaryPowerKpi && secondaryPowerKpi[0],
      });
    } catch (e) {
      console.error("Error logging chart state:", e);
    }

    am4core.useTheme(am4themes_animated);
    const chart = am4core.create(chartRef.current, am4charts.XYChart);
    chart.logo.disabled = true;
    chart.dateFormatter.inputDateFormat = "yyyy-MM-dd HH:mm:ss";

    // --- Determine Axis Type ---
    const isCategoryResolution = ["week", "quarter", "halfyear"].includes(
      resolution?.toLowerCase?.()
    );

    const categoryIntervals = new Set();
    // --- X Axis ---
    let xAxis;
    if (isCategoryResolution) {
      // Category axis for aggregated intervals like W1, Q1, H1, etc.
      xAxis = chart.xAxes.push(new am4charts.CategoryAxis());
      xAxis.dataFields.category = "interval";
      xAxis.renderer.grid.template.stroke = am4core.color("#ffffff");
      xAxis.renderer.labels.template.fill = am4core.color("#ffffff");
      xAxis.renderer.labels.template.fontSize = 11;
      xAxis.renderer.minGridDistance = 30; // Reduced for better spacing with categorical data

      // Set appropriate title based on resolution

      xAxis.title.fill = am4core.color("#ffffff");
    } else {
      // Date axis for timestamp data
      xAxis = chart.xAxes.push(new am4charts.DateAxis());
      xAxis.groupData = false;
      xAxis.skipEmptyPeriods = true;
      xAxis.renderer.grid.template.stroke = am4core.color("#ffffff");
      xAxis.renderer.labels.template.fill = am4core.color("#ffffff");
      xAxis.renderer.labels.template.fontSize = 11;
      xAxis.renderer.minGridDistance = 60;

      // Dynamic interval & date format
      // if (liveToggle || resolution === "5 Mins") {
      //   xAxis.baseInterval = { timeUnit: "minute", count: 5 };
      //   xAxis.dateFormats.setKey("minute", "HH:mm");
      //   xAxis.tooltipDateFormat = "yyyy-MM-dd HH:mm";
      // } else if (resolution === "day") {
      //   xAxis.baseInterval = { timeUnit: "day", count: 1 };
      //   xAxis.dateFormats.setKey("day", "dd MMM");
      //   xAxis.tooltipDateFormat = "dd MMM yyyy";
      // } else if (resolution === "month") {
      //   xAxis.baseInterval = { timeUnit: "month", count: 1 };
      //   xAxis.dateFormats.setKey("month", "MMM yyyy");
      //   xAxis.tooltipDateFormat = "MMM yyyy";
      // } else if (resolution === "year") {
      //   xAxis.baseInterval = { timeUnit: "year", count: 1 };
      //   xAxis.dateFormats.setKey("year", "yyyy");
      //   xAxis.tooltipDateFormat = "yyyy";
      // }

      if (liveToggle) {
        const now = new Date();
        const startOfDay = new Date(now);
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date(now);
        endOfDay.setHours(23, 55, 0, 0);

        xAxis.min = startOfDay.getTime();
        xAxis.max = endOfDay.getTime();

        // Set base interval to 5 minutes for live mode
        xAxis.baseInterval = { timeUnit: "minute", count: 5 };
        xAxis.dateFormats.setKey("minute", "HH:mm");
        xAxis.tooltipDateFormat = "HH:mm";

        // console.log(
        //   "📊 Live mode: Chart range set to",
        //   startOfDay.toLocaleString(),
        //   "to",
        //   endOfDay.toLocaleString()
        // );
      }
      // Normal mode intervals
      else if (resolution === "5 Mins") {
        xAxis.baseInterval = { timeUnit: "minute", count: 5 };
        xAxis.dateFormats.setKey("minute", "HH:mm");
        xAxis.tooltipDateFormat = "yyyy-MM-dd HH:mm";
      } else if (resolution === "day") {
        xAxis.baseInterval = { timeUnit: "day", count: 1 };
        xAxis.dateFormats.setKey("day", "dd MMM");
        xAxis.tooltipDateFormat = "dd MMM yyyy";
      } else if (resolution === "month") {
        xAxis.baseInterval = { timeUnit: "month", count: 1 };
        xAxis.dateFormats.setKey("month", "MMM yyyy");
        xAxis.tooltipDateFormat = "MMM yyyy";
      } else if (resolution === "year") {
        xAxis.baseInterval = { timeUnit: "year", count: 1 };
        xAxis.dateFormats.setKey("year", "yyyy");
        xAxis.tooltipDateFormat = "yyyy";
      }
    }

    // --- Y Axes ---
    const makeYAxis = (title, opposite = false) => {
      const axis = chart.yAxes.push(new am4charts.ValueAxis());
      axis.title.text = title;
      axis.renderer.opposite = opposite;
      axis.renderer.grid.template.stroke = am4core.color("#ffffff");
      axis.renderer.labels.template.fill = am4core.color("#ffffff");
      axis.renderer.labels.template.fontSize = 12;
      axis.extraMax = 0.1;
      axis.maxPrecision = 2;
      axis.title.fill = am4core.color("#ffffff");
      axis.title.fontSize = 12;
      axis.title.rotation = 270;
      return axis;
    };

    // Get full labels with units for y-axis titles
    const primaryYAxisTitle = selections.primary.params.length
      ? getFullLabelWithUnits(selections.primary.params, primaryData)
      : selections.primary.kpi.length
        ? getFullLabelWithUnits(selections.primary.kpi, primaryData)
        : "Primary";

    const secondaryYAxisTitle = selections.secondary.params.length
      ? getFullLabelWithUnits(selections.secondary.params, secondaryData)
      : selections.secondary.kpi.length
        ? getFullLabelWithUnits(selections.secondary.kpi, secondaryData)
        : "Secondary";

    const yAxisLeft = makeYAxis(primaryYAxisTitle);

    const yAxisRight = makeYAxis(secondaryYAxisTitle, true);

    // --- Helper: Add Line Series ---
    const addLineSeries = ({
      name,
      data,
      yAxis,
      valueField = "value",
      color,
    }) => {
      if (!Array.isArray(data) || !data.length) return;

      const series = chart.series.push(new am4charts.LineSeries());
      series.name = name;
      series.dataFields.valueY = valueField;
      series.yAxis = yAxis;
      series.strokeWidth = 2;
      series.tensionX = 0.8;
      series.tooltipText = `[bold]{name}[/]: {valueY}`;
      series.tooltip.getFillFromObject = false;
      series.tooltip.background.fill = am4core.color("#000");
      series.tooltip.label.fill = am4core.color("#fff");

      if (color) series.stroke = am4core.color(color);

      // ✅ Bind correct x field based on resolution
      if (isCategoryResolution) {
        series.dataFields.categoryX = "interval";
        // For categorical data, ensure we have valid string intervals
        series.data = data.filter(
          (item) => item.interval && item.interval.toString().trim() !== ""
        );
      } else {
        series.dataFields.dateX = "date";
        series.data = data.filter(
          (item) => item.date && !isNaN(new Date(item.date).getTime())
        );
      }

      // Add circle for single-point data
      if (series.data.length === 1) {
        const bullet = series.bullets.push(new am4charts.CircleBullet());
        bullet.circle.radius = 5;
        bullet.circle.strokeWidth = 2;
        bullet.circle.fill = am4core.color(color || "#ffffff");
        bullet.circle.stroke = am4core.color("#000000");
      } else {
        series.bullets.clear();
      }
    };

    // --- Helper: Format Data ---
    const formatData = (
      dataArray,
      keyMap = { time: "interval", value: "value" }
    ) => {
      if (!Array.isArray(dataArray)) return [];
      return dataArray
        .map((d) => {
          const obj = {
            value: d[keyMap.value],
            label: d.label,
            totalRadiation: d.totalRadiation,
            suppression: d.Suppression,
            predictedPower: d.PredictedPower
          };

          if (isCategoryResolution) {
            const interval = d[keyMap.time] || d.interval || d.Label || "";
            obj.interval = interval;
            // collect the category for the axis domain
            if (interval && String(interval).trim() !== "") {
              categoryIntervals.add(String(interval));
            }
          } else {
            const dateString = d[keyMap.time] || d.date || "";
            if (dateString) {
              // Normalize spacing to T for ISO-like strings
              const s = String(dateString).replace(" ", "T");
              const parsed = new Date(s);

              // If the incoming string is an explicit UTC timestamp (ends with Z)
              // or contains a timezone offset, browsers will create a Date in UTC
              // which is then displayed in the user's local timezone (causing a shift).
              // To display the original clock time from the server (no timezone shift),
              // create a Date using the UTC components as local values. This preserves
              // the hour/minute seen in the server timestamp instead of converting.
              if (s.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(s)) {
                obj.date = new Date(
                  parsed.getUTCFullYear(),
                  parsed.getUTCMonth(),
                  parsed.getUTCDate(),
                  parsed.getUTCHours(),
                  parsed.getUTCMinutes(),
                  parsed.getUTCSeconds(),
                  parsed.getUTCMilliseconds()
                );
              } else {
                obj.date = parsed;
              }
            }
          }
          return obj;
        })
        .filter((item) => {
          if (isCategoryResolution) {
            return item.interval && item.interval.toString().trim() !== "";
          } else {
            return item.date && !isNaN(item.date.getTime());
          }
        });
    };

    // --- Generic Group & Add Function ---
    const processAndAddSeries = (
      dataArray,
      yAxis,
      color,
      valueField = "value"
    ) => {
      if (!Array.isArray(dataArray) || !dataArray.length) return;

      const grouped = dataArray.reduce((acc, item) => {
        if (!acc[item.label]) acc[item.label] = {};
        // Use interval as key for grouping
        const intervalKey = item.interval || item.time || "";
        if (intervalKey) {
          acc[item.label][intervalKey] = item;
        }
        return acc;
      }, {});

      Object.entries(grouped).forEach(([label, items]) => {
        const sorted = Object.values(items).sort((a, b) => {
          if (isCategoryResolution) {
            // For categorical data, maintain the order as provided or sort alphabetically
            return 0; // Keep original order for W1, W2, Q1, Q2, etc.
          }
          // For date-based data, sort by date
          return (
            new Date(a.interval || a.date) - new Date(b.interval || b.date)
          );
        });

        addLineSeries({
          name: `${label}`,
          data: formatData(sorted),
          yAxis,
          color,
          valueField,
        });
      });
    };

    // --- Add All Series ---
    const normalizedPrimaryChart =
      convertBackendShapeToChartArray(primaryChartData);
    const normalizedSecondaryChart =
      convertBackendShapeToChartArray(secondaryChartData);

    [normalizedPrimaryChart, normalizedSecondaryChart].forEach((arr, i) => {
      const yAxis = i === 0 ? yAxisLeft : yAxisRight;
      if (!Array.isArray(arr)) return;
      arr.forEach((item) => {
        const seriesArray = Array.isArray(item.series) ? item.series : [];
        if (!seriesArray.length) return;
        seriesArray.forEach(({ param, values }) => {
          addLineSeries({
            name: param,
            data: formatData(values, { time: "time", value: "value" }),
            yAxis,
          });
        });
      });
    });

    // Irradiance
    [prirmaryIrradianceKpi, secondaryIrradianceKpi].forEach((data, i) =>
      processAndAddSeries(
        data,
        i === 0 ? yAxisLeft : yAxisRight,
        undefined,
        "totalRadiation"
      )
    );

    // Power
    processAndAddSeries(
      prirmaryPowerKpi,
      yAxisLeft,
      "#00bfff",
      "value",
      " (Power)"
    );
    processAndAddSeries(
      secondaryPowerKpi,
      yAxisRight,
      "#ff7f50",
      "value",
      " (Power)"
    );

    // Specific Yield
    processAndAddSeries(prirmarySpecificYieldKpi, yAxisLeft, "#9370DB");
    processAndAddSeries(secondarySpecificYieldKpi, yAxisRight, "#FFD700");

    // Performance Ratio
    processAndAddSeries(prirmaryPerformanceRationKpi, yAxisLeft, "#32CD32");
    processAndAddSeries(secondaryPerformanceRationKpi, yAxisRight, "#DC143C");

    // Deviation
    processAndAddSeries(prirmaryDeviationKpi, yAxisLeft, "#1E90FF");
    processAndAddSeries(secondaryDeviationKpi, yAxisRight, "#FF4500");

    // Theoretical Yield
    processAndAddSeries(prirmaryTheoreticalYieldKpi, yAxisLeft, "#20B2AA");
    processAndAddSeries(secondaryTheoreticalYieldKpi, yAxisRight, "#FF8C00");

    // Suppression
    const addSuppressionSeries = (obj, yAxis) => {
      if (!obj || Object.keys(obj).length === 0) return;
      Object.entries(obj).forEach(([plant, data]) =>
        addLineSeries({
          name: `${plant} - Suppression (kWh)`,
          data: formatData(data, { time: "Label", value: "Suppression" }),
          yAxis,
          color: "#FFD700",
          valueField: "suppression",
        })
      );
    };
    addSuppressionSeries(primarySuppressionData, yAxisLeft);
    addSuppressionSeries(secondarySuppressionData, yAxisRight);

    // Predicted Power
    const addPredictedPowerSeries = (obj, yAxis) => {
      if (!obj || Object.keys(obj).length === 0) return;
      Object.entries(obj).forEach(([plant, data]) =>
        addLineSeries({
          name: `${plant} - Predicted Power (kW)`,
          data: formatData(data, { time: "Label", value: "PredictedPower" }),
          yAxis,
          color: "#FF69B4", // Different color for PredictedPower
          valueField: "predictedPower",
        })
      );
    };
    addPredictedPowerSeries(primaryPredictedPowerData, yAxisLeft);
    addPredictedPowerSeries(secondaryPredictedPowerData, yAxisRight);

    // Production (Active Power kW)
    processAndAddSeries(primaryProductionKpiData, yAxisLeft, "#00ff99");
    processAndAddSeries(secondaryProductionKpiData, yAxisRight, "#ffa500");

    // Update y-axis labels dynamically
    if (primaryProductionKpiData?.length)
      yAxisLeft.title.text = "Active Power (kW)";
    if (secondaryProductionKpiData?.length)
      yAxisRight.title.text = "Active Power (kW)";

    if (isCategoryResolution) {
      const sortCategories = (a, b) => {
        // Parse category format like "W49 2025", "Q4 2025", "H1 2026"
        // Expected format: [PREFIX][NUMBER] [YEAR]
        const parseCategory = (str) => {
          const match = String(str).match(/^([A-Za-z]+)(\d+)\s+(\d{4})$/);
          if (match) {
            return {
              prefix: match[1].toUpperCase(),
              number: parseInt(match[2], 10),
              year: parseInt(match[3], 10)
            };
          }
          // Fallback for simple format like "W1", "Q2"
          const simpleMatch = String(str).match(/^([A-Za-z]+)(\d+)$/);
          if (simpleMatch) {
            return {
              prefix: simpleMatch[1].toUpperCase(),
              number: parseInt(simpleMatch[2], 10),
              year: 0
            };
          }
          return null;
        };

        const parsedA = parseCategory(a);
        const parsedB = parseCategory(b);

        if (parsedA && parsedB) {
          // First sort by year
          if (parsedA.year !== parsedB.year) {
            return parsedA.year - parsedB.year;
          }
          // Then sort by period number (week, quarter, half-year)
          return parsedA.number - parsedB.number;
        }

        // Fallback: lexical comparison
        return String(a).localeCompare(String(b));
      };

      const domain = Array.from(categoryIntervals)
        .sort(sortCategories)
        .map((interval) => ({ interval }));
      chart.data = domain; // this makes CategoryAxis render labels
    }
    // --- Cursor ---
    chart.cursor = new am4charts.XYCursor();
    chart.cursor.xAxis = xAxis;
    chart.cursor.behavior = "zoomX";
    chart.cursor.lineY.disabled = false;
    // chart.cursor.behavior = "panX";
    // chart.cursor.lineY.disabled = false;

    // Allow dragging/resizing of series container for smoother pan interactions
    // if (chart.seriesContainer) {
    //   chart.seriesContainer.draggable = true;
    //   chart.seriesContainer.resizable = true;
    // }
    // Enable mouse wheel horizontal panning (optional UX improvement)
    // chart.mouseWheelBehavior = "panX";

    // --- Legend ---
    chart.legend = new am4charts.Legend();
    chart.legend.labels.template.fill = am4core.color("#ffffff");
    chart.legend.scrollable = true;
    chart.legend.maxHeight = 80;

    // Add this function in your useLayoutEffect, after the legend and before the fullscreen button code

    // --- Export Controls with Data ---
    const addExportControls = () => {
      // Create controls wrapper if it doesn't exist
      let exportWrapper =
        chart.svgContainer.htmlElement.querySelector(".export-controls");

      if (!exportWrapper) {
        exportWrapper = document.createElement("div");
        exportWrapper.className = "export-controls";
        exportWrapper.style.position = "absolute";
        exportWrapper.style.top = "-30px";
        exportWrapper.style.right = "50px"; // Position next to fullscreen button
        exportWrapper.style.zIndex = "1000";
        exportWrapper.style.display = "flex";
        exportWrapper.style.alignItems = "center";
        exportWrapper.style.gap = "4px";
        chart.svgContainer.htmlElement.appendChild(exportWrapper);
      } else {
        exportWrapper.innerHTML = "";
      }

      const createButton = (svgPath, callback, tooltip) => {
        const button = document.createElement("button");
        button.style.backgroundColor = "transparent";
        button.style.border = "none";
        button.style.borderRadius = "6px";
        button.style.padding = "5px";
        button.style.cursor = "pointer";
        button.style.display = "inline-flex";
        button.style.justifyContent = "center";
        button.style.alignItems = "center";
        button.style.width = "30px";
        button.style.height = "30px";
        button.style.margin = "2px";
        button.style.color = "white";
        button.title = tooltip;
        button.style.transition = "background-color 0.2s ease";

        button.addEventListener("mouseenter", () => {
          button.style.backgroundColor = "rgba(255, 255, 255, 0.1)";
        });
        button.addEventListener("mouseleave", () => {
          button.style.backgroundColor = "transparent";
        });

        button.innerHTML = `
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" 
          stroke-width="2" stroke-linecap="round" stroke-linejoin="round" 
          xmlns="http://www.w3.org/2000/svg">
          ${svgPath}
      </svg>
    `;

        button.addEventListener("click", callback);
        exportWrapper.appendChild(button);
        return button;
      };

      // Extract KPI/Param name from column name
      const getKpiParamName = (columnName) => {
        // Map of column name patterns to KPI/Param display names
        const kpiMap = {
          // KPIs
          "specific_yield": "Specific Yield (kWh/kWp)",
          "Deviation SY": "Deviation SY",
          "performance_ratio": "Performance Ratio (%)",
          "deviation": "Deviation",
          "production": "Active Power (kW)",
          "irradiance": "Irradiance (kW/m²)",
          "power": "Rated Capacity (kWp)",
          "suppression": "Suppression",
          "predicted_power": "Predicted Power",
          "theory_power": "Theoretical Yield",
          // Device parameters from inverter (longer keys must come before 'power' to avoid substring conflicts)
          "grid_phase_a_current": "Grid Phase A Current (A)",
          "grid_phase_b_current": "Grid Phase B Current (A)",
          "grid_phase_c_current": "Grid Phase C Current (A)",
          "grid_phase_a_voltage": "Grid Phase A Voltage (V)",
          "grid_phase_b_voltage": "Grid Phase B Voltage (V)",
          "grid_phase_c_voltage": "Grid Phase C Voltage (V)",
          "grid_ab_line_voltage": "Grid AB Line Voltage (V)",
          "grid_bc_line_voltage": "Grid BC Line Voltage (V)",
          "grid_ca_line_voltage": "Grid CA Line Voltage (V)",
          "device_efficiency": "Device Efficiency (%)",
          "device_temperature": "Device Temperature (°C)",
          "power_factor": "Power Factor",
          "active_power": "Active Power (kW)",
          "reactive_power": "Reactive Power (kvar)",
          "grid_frequency": "Grid Frequency (Hz)",
          "daily_energy": "Daily Energy (kWh)",
          "total_input_power": "Total Input Power (kW)",
          // Device parameters from MPPT
          "dc_cumulative_energy": "DC Cumulative Energy (kWh)",
          // Device parameters from PV
          "input_current": "Input Current (A)",
          "input_voltage": "Input Voltage (V)",
          "wapda_power": "Wapda Power (kW)",
        };

        if (!columnName || typeof columnName !== "string") return columnName;

        // Normalize the incoming column name: lowercase and remove non-alphanumeric
        const normalize = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
        const normalizedColumn = normalize(columnName);

        // Check keys in order of decreasing length so longer identifiers
        // (e.g., 'predicted_power' -> 'predictedpower') match before
        // shorter substrings like 'power'. This prevents 'PredictedPower'
        // from being incorrectly mapped to 'Power'.
        const entries = Object.entries(kpiMap).map(([k, v]) => ({
          nk: normalize(k),
          v,
        }));
        entries.sort((a, b) => b.nk.length - a.nk.length);
        for (const { nk, v } of entries) {
          if (normalizedColumn.includes(nk)) return v;
        }

        // Fallback: if the column is just 'value' and other identifying
        // properties exist, return a generic 'Value' label so it's still exported
        if (normalizedColumn === "value") return "Value";

        return columnName;
      };

      // Prepare data for XLSX export according to specifications
      const prepareExportData = () => {
        const startDateStr = formatDate(startDate);
        const endDateStr = formatDate(endDate);

        // Map to accumulate rows keyed by unique combination
        const rowMap = new Map();
        // Track dynamic keys separately for primary and secondary so we can
        // order primary columns first, then secondary columns in the export.
        const primaryDynamicKeys = new Set();
        const secondaryDynamicKeys = new Set();

        // Include axis (side) in the key so Primary and Secondary data are always in separate rows
        const makeKey = (dateStr, plant, level, deviceIds, side) => `${dateStr}||${plant}||${level}||${deviceIds}||${side || ""}`;

        const ensureRow = (dateStr, plant, level, deviceIds, side) => {
          const key = makeKey(dateStr, plant, level, deviceIds, side);
          if (!rowMap.has(key)) {
            rowMap.set(key, {
              Date: dateStr,
              Axis: side || "", // set Axis when row is created
              Plant: plant,
              "Device Type": level,
              "Device Ids": deviceIds,
            });
          }
          return rowMap.get(key);
        };

        // Helper to normalize and add numeric KPI fields from a data item
        const addNumericFields = (targetRow, item, side = null) => {
          Object.keys(item || {}).forEach((k) => {
            if (k === "timestamp" || k === "label" || k === "interval" || k === "time") return;
            const v = item[k];
            const isNumber = typeof v === "number" || (!isNaN(v) && v !== null && v !== "");
            if (!isNumber) return;
            const col = getKpiParamName(k);
            // Track column in appropriate set for ordering
            if (side === "Primary") primaryDynamicKeys.add(col);
            else if (side === "Secondary") secondaryDynamicKeys.add(col);
            else {
              // Fallback: add to primary set to prefer primary ordering
              primaryDynamicKeys.add(col);
            }
            // Set Axis on the row if side is provided and Axis not set yet
            if (side && (!targetRow.Axis || targetRow.Axis === "")) {
              targetRow.Axis = side;
            }
            // If value already exists for this column, prefer the latest (overwrite)
            targetRow[col] = typeof v === "number" ? v : Number(v);
          });
        };

        // Extract from general API response shape (handle both primary & secondary)
        const extractFromRawApiResponse = (apiResponse) => {
          if (!apiResponse) return;
          const dataBody = apiResponse.data || apiResponse;

          const processArray = (dataArray, sideLabel = null) => {
            if (!Array.isArray(dataArray)) return;
            dataArray.forEach((groupItem) => {
              const plantsArray = groupItem.plants || [groupItem];
              if (!Array.isArray(plantsArray)) return;

              plantsArray.forEach((plantObj) => {
                const plant = plantObj.plant || "Unknown";
                const deviceIds = (plantObj.deviceIds || []).join(", ") || "N/A";
                const level = plantObj.level || "PLANT";
                const dataPoints = plantObj.data || [];
                if (!Array.isArray(dataPoints)) return;

                dataPoints.forEach((dataItem) => {
                  // Normalize Label if it's in suppression format ("YYYY-MM-DD HH:MM:SS")
                  let rawTimestamp = dataItem.timestamp || dataItem.time || dataItem.date || dataItem.interval;
                  if ((dataItem.Label && typeof dataItem.Label === "string") && !rawTimestamp) {
                    const labelMatch = dataItem.Label.match(/^(\d{4})-(\d{2})-(\d{2})\s(\d{2}):(\d{2}):(\d{2})/);
                    if (labelMatch) {
                      rawTimestamp = `${labelMatch[1]}-${labelMatch[2]}-${labelMatch[3]}T${labelMatch[4]}:${labelMatch[5]}:${labelMatch[6]}.000Z`;
                    } else {
                      rawTimestamp = dataItem.Label;
                    }
                  }
                  const dateStr = formatTimestamp(rawTimestamp);
                  const row = ensureRow(dateStr, plant, level, deviceIds, sideLabel);
                  addNumericFields(row, dataItem, sideLabel);
                });
              });
            });
          };

          // Always attempt to process both primary and secondary arrays if present
          if (Array.isArray(dataBody.primary)) processArray(dataBody.primary, "Primary");
          if (Array.isArray(dataBody.secondary)) processArray(dataBody.secondary, "Secondary");
        };

        // Extract from suppression/predicted-power API shape
        const extractFromSuppressionFormat = (apiResponse, isSecondary = false) => {
          if (!apiResponse) return;
          const dataBody = isSecondary ? apiResponse.secondary : apiResponse.primary;
          if (!dataBody || typeof dataBody !== "object") return;

          Object.keys(dataBody).forEach((plantName) => {
            const plantData = dataBody[plantName];
            if (!Array.isArray(plantData)) return;
            plantData.forEach((dataItem) => {
              // Handle Label format from suppression API ("2025-12-01 00:00:00") 
              // by converting to ISO format before formatTimestamp so it matches other APIs
              let dateStr;
              if (dataItem.Label && typeof dataItem.Label === "string") {
                // Label is in "YYYY-MM-DD HH:MM:SS" format, convert to ISO and then format consistently
                const labelMatch = dataItem.Label.match(/^(\d{4})-(\d{2})-(\d{2})\s(\d{2}):(\d{2}):(\d{2})/);
                if (labelMatch) {
                  // Reconstruct as ISO string: "2025-12-01T00:00:00.000Z"
                  const isoStr = `${labelMatch[1]}-${labelMatch[2]}-${labelMatch[3]}T${labelMatch[4]}:${labelMatch[5]}:${labelMatch[6]}.000Z`;
                  dateStr = formatTimestamp(isoStr);
                } else {
                  dateStr = dataItem.Label;
                }
              } else {
                dateStr = formatTimestamp(dataItem.timestamp || dataItem.time || dataItem.date);
              }
              const sideLabel = isSecondary ? "Secondary" : "Primary";
              const row = ensureRow(dateStr, plantName, "PLANT", "N/A", sideLabel);
              // add numeric fields like PredictedPower, Suppression
              addNumericFields(row, dataItem, isSecondary ? "Secondary" : "Primary");
            });
          });
        };

        // Process raw API responses into rowMap
        if (rawApiResponse) {
          // For each stored raw response, attempt to extract both primary and secondary
          if (rawApiResponse.api1Data) {
            extractFromRawApiResponse(rawApiResponse.api1Data);
          }
          if (rawApiResponse.api2Data) {
            extractFromRawApiResponse(rawApiResponse.api2Data);
          }
          if (rawApiResponse.theoreticalYieldData) {
            extractFromRawApiResponse(rawApiResponse.theoreticalYieldData);
          }
          if (rawApiResponse.irradianceData) {
            extractFromRawApiResponse(rawApiResponse.irradianceData);
          }
          if (rawApiResponse.suppressionData) {
            extractFromSuppressionFormat(rawApiResponse.suppressionData, false);
            if (rawApiResponse.suppressionData?.secondary && Object.keys(rawApiResponse.suppressionData.secondary).length) {
              extractFromSuppressionFormat(rawApiResponse.suppressionData, true);
            }
          }
        }

        // Build final array and ensure column order: fixed cols then sorted dynamic keys
        // Filter columns based on user selections (only include selected KPIs and params)
        const filterColumnsBySelection = (allCols, selectedKpis, selectedParams) => {
          // Get list of KPI/param names that should be included
          const selectedNames = new Set();

          // Add selected KPIs
          (selectedKpis || []).forEach((kpi) => {
            const colName = getKpiParamName(kpi);
            selectedNames.add(colName);
            // For Theoretical Yield, also add the alternative mapping to catch "theory_power"
            if (kpi === "Theoretical Yield") {
              selectedNames.add("Theoretical Yield");
            }
          });

          // Add selected params
          (selectedParams || []).forEach((param) => {
            const colName = getKpiParamName(param);
            selectedNames.add(colName);
            // For Theoretical Yield param variant, also add the display name
            if (param === "Theoretical Yield") {
              selectedNames.add("Theoretical Yield");
            }
          });

          // Filter columns to only those in selectedNames
          return Array.from(allCols).filter((col) => selectedNames.has(col));
        };

        const filteredPrimaryCols = filterColumnsBySelection(
          primaryDynamicKeys,
          selections.primary.kpi,
          selections.primary.params
        ).sort();

        const filteredSecondaryCols = filterColumnsBySelection(
          secondaryDynamicKeys,
          selections.secondary.kpi,
          selections.secondary.params
        ).sort();

        // Merge columns and remove duplicates - when same KPI is selected in both,
        // only show one column (Axis column distinguishes Primary vs Secondary data)
        const allDynamicCols = [...new Set([...filteredPrimaryCols, ...filteredSecondaryCols])].sort();

        const fixedCols = ["Date", "Axis", "Plant", "Device Type", "Device Ids"];
        const headers = fixedCols.concat(allDynamicCols);

        const result = Array.from(rowMap.values()).map((row) => {
          // Ensure all dynamic columns exist, fill missing with dash
          allDynamicCols.forEach((k) => {
            if (!(k in row) || row[k] === null || row[k] === undefined) {
              row[k] = "-";
            }
          });

          return row;
        });

        // Return both headers and rows so export uses consistent column ordering
        return { headers, rows: result };
      };

      // Export as PNG
      createButton(
        `<path d="M12 2L19 9H14V15H10V9H5L12 2Z" />
     <rect x="4" y="17" width="16" height="4" rx="1" ry="1" />`,
        () => {
          if (chart && chart.exporting) {
            chart.exporting.export("png", {
              quality: 1.0,
              width: 1920,
              height: 1080,
            });
          }
        },
        "Export as PNG"
      );

      // Export as XLSX
      createButton(
        `<path d="M4 3h12l5 5v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
     <path d="M14 3v5h5M9 17l-3-3m0 0 3-3m-3 3h6" />`,
        () => {
          const prepared = prepareExportData();

          // If there's no data, warn the user instead of exporting an empty file
          if (!prepared || !prepared.rows || prepared.rows.length === 0) {
            alert("No chart data available to export.");
            return;
          }

          const exportRows = prepared.rows;
          const headers = prepared.headers;

          // Prepare metadata
          const startDateStr = formatDate(startDate);
          const endDateStr = formatDate(endDate);
          // const generatedOn = formatTimestamp(new Date().toISOString());
          const generatedOn = formatTimestampGenOn(new Date());


          // CSV fallback helper (reliable, no external deps)
          const downloadCSV = (rows, filename = "Historic_Analysis.csv") => {
            if (!Array.isArray(rows) || rows.length === 0) return;
            const cols = headers;
            const escapeCell = (val) => {
              // Convert null/undefined to "-"
              if (val === null || val === undefined) val = "-";
              const s = String(val);
              const esc = s.replace(/"/g, '""');
              return /[",\n]/.test(esc) ? `"${esc}"` : esc;
            };

            const headerLine = cols.join(",");
            const dataLines = rows.map((row) => cols.map((c) => escapeCell(row[c])).join(","));

            // Prepend metadata lines
            const metadataLines = [
              `Start Date:,${startDateStr}`,
              `End Date:,${endDateStr}`,
              `Resolution:,${resolution}`,
              `Generated On:,${generatedOn}`,
              "",
            ];

            const csv = metadataLines.concat([headerLine]).concat(dataLines).join("\n");
            const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
          };

          // Download XLSX using ExcelJS from CDN
          const downloadXLSXWithExcelJS = async (rows, filename = "Historic_Analysis.xlsx") => {
            if (!Array.isArray(rows) || rows.length === 0) return false;

            try {
              // Create workbook and worksheet using imported ExcelJS
              const workbook = new ExcelJS.Workbook();
              const worksheet = workbook.addWorksheet("Historic Analysis");

              // ✅ Add metadata rows
              worksheet.getCell("A1").value = "Start Date:";
              worksheet.getCell("B1").value = startDateStr;
              worksheet.getCell("A2").value = "End Date:";
              worksheet.getCell("B2").value = endDateStr;
              worksheet.getCell("A3").value = "Resolution:";
              worksheet.getCell("B3").value = resolution;
              worksheet.getCell("A4").value = "Generated On:";
              worksheet.getCell("B4").value = generatedOn;

              // ✅ Bold and align metadata labels
              ["A1", "A2", "A3", "A4"].forEach((cell) => {
                worksheet.getCell(cell).font = { bold: true, size: 11 };
                worksheet.getCell(cell).alignment = {
                  horizontal: "left",
                  vertical: "middle",
                };
              });

              // ✅ Bold metadata values
              ["B1", "B2", "B3", "B4"].forEach((cell) => {
                worksheet.getCell(cell).font = { bold: true, size: 11 };
                worksheet.getCell(cell).alignment = {
                  horizontal: "left",
                  vertical: "middle",
                };
              });

              // ✅ Empty row after metadata
              worksheet.addRow([]);

              // ✅ Header row (row 6)
              const headerRowIndex = 6;
              const headerRow = worksheet.getRow(headerRowIndex);
              // Set header values in the defined order
              headerRow.values = headers;
              headerRow.font = { bold: true, size: 11 };
              headerRow.alignment = { horizontal: "center", vertical: "middle" };

              // ✅ Style header row with light gray background
              headerRow.eachCell((cell) => {
                cell.fill = {
                  type: "pattern",
                  pattern: "solid",
                  fgColor: { argb: "FFEFEFEF" },
                };
                cell.border = {
                  top: { style: "thin" },
                  left: { style: "thin" },
                  bottom: { style: "thin" },
                  right: { style: "thin" },
                };
              });

              // ✅ Freeze header row
              worksheet.views = [{ state: "frozen", xSplit: 0, ySplit: headerRowIndex }];

              // ✅ Add data rows using same header order
              rows.forEach((row) => {
                const rowValues = headers.map((h) => {
                  const val = row[h];
                  // If value is null or undefined, show "-" instead
                  return val === null || val === undefined ? "-" : val;
                });
                const dataRow = worksheet.addRow(rowValues);
                dataRow.alignment = { horizontal: "center", vertical: "middle" };
                dataRow.eachCell((cell) => {
                  cell.border = {
                    top: { style: "thin" },
                    left: { style: "thin" },
                    bottom: { style: "thin" },
                    right: { style: "thin" },
                  };
                });
              });

              // ✅ Auto column width based on content
              worksheet.columns.forEach((column) => {
                let maxLength = 10;
                column.eachCell({ includeEmpty: true }, (cell) => {
                  const value = cell.value ? cell.value.toString() : "";
                  maxLength = Math.max(maxLength, value.length);
                });
                column.width = maxLength + 2;
              });

              // ✅ Generate and download
              const buffer = await workbook.xlsx.writeBuffer();
              const blob = new Blob([buffer], {
                type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = filename;
              document.body.appendChild(a);
              a.click();
              a.remove();
              URL.revokeObjectURL(url);
              return true;
            } catch (err) {
              console.warn("ExcelJS XLSX generation failed:", err);
              return false;
            }
          };

          // Try ExcelJS XLSX first; fall back to CSV
          (async () => {
            const filename = `Historic_Analysis_Export_${startDateStr}_to_${endDateStr}.xlsx`;
            const ok = await downloadXLSXWithExcelJS(exportRows, filename);
            if (!ok) {
              downloadCSV(exportRows, filename.replace(".xlsx", ".csv"));
            }
          })();
        },
        "Export as XLSX"
      );
    };

    // Call this function after all series are added and legend configuration
    addExportControls();

    // Your existing fullscreen button code continues below...

    ///====================================================
    // --- Fullscreen Button (White Icon, Auto-Hide on Fullscreen) ---

    // Create a wrapper for controls
    const controlsWrapper = document.createElement("div");
    controlsWrapper.style.position = "absolute";
    controlsWrapper.style.top = "-30px"; // ⬆️ moved closer to top
    controlsWrapper.style.right = "8px";
    controlsWrapper.style.zIndex = "1000";
    controlsWrapper.style.display = "flex";
    controlsWrapper.style.alignItems = "center";
    controlsWrapper.style.gap = "4px";

    // Append to chart container
    chart.svgContainer.htmlElement.style.position = "relative";
    chart.svgContainer.htmlElement.appendChild(controlsWrapper);

    // Utility to create buttons
    const createButton = (callback, tooltip) => {
      const button = document.createElement("button");
      button.style.backgroundColor = "transparent";
      button.style.border = "none";
      button.style.borderRadius = "6px";
      button.style.padding = "5px";
      button.style.cursor = "pointer";
      button.style.display = "inline-flex";
      button.style.justifyContent = "center";
      button.style.alignItems = "center";
      button.style.width = "30px";
      button.style.height = "30px";
      button.style.margin = "2px";
      button.style.color = "white";
      button.title = tooltip;

      // White Font Awesome-style expand icon
      button.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 640 640" fill="white">
      <path d="M128 96C110.3 96 96 110.3 96 128L96 224C96 241.7 110.3 256 128 256C145.7 256 160 241.7 160 224L160 160L224 160C241.7 160 256 145.7 256 128C256 110.3 241.7 96 224 96L128 96zM160 416C160 398.3 145.7 384 128 384C110.3 384 96 398.3 96 416L96 512C96 529.7 110.3 544 128 544L224 544C241.7 544 256 529.7 256 512C256 494.3 241.7 480 224 480L160 480L160 416zM416 96C398.3 96 384 110.3 384 128C384 145.7 398.3 160 416 160L480 160L480 224C480 241.7 494.3 256 512 256C529.7 256 544 241.7 544 224L544 128C544 110.3 529.7 96 512 96L416 96zM544 416C544 398.3 529.7 384 512 384C494.3 384 480 398.3 480 416L480 480L416 480C398.3 480 384 494.3 384 512C384 529.7 398.3 544 416 544L512 544C529.7 544 544 529.7 544 512L544 416z"/>
    </svg>
  `;

      button.addEventListener("click", callback);
      controlsWrapper.appendChild(button);
      return button;
    };

    // --- Fullscreen toggle logic ---
    let isFullscreen = false;

    const fullscreenButton = createButton(() => {
      const chartEl = chart.svgContainer.htmlElement;

      if (!isFullscreen) {
        if (chartEl.requestFullscreen) chartEl.requestFullscreen();
        else if (chartEl.webkitRequestFullscreen)
          chartEl.webkitRequestFullscreen();
        else if (chartEl.msRequestFullscreen) chartEl.msRequestFullscreen();
      } else {
        if (document.exitFullscreen) document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        else if (document.msExitFullscreen) document.msExitFullscreen();
      }
    }, "Toggle Fullscreen");

    // --- Hide button while in fullscreen ---
    document.addEventListener("fullscreenchange", () => {
      isFullscreen = !!document.fullscreenElement;
      fullscreenButton.style.display = isFullscreen ? "none" : "inline-flex";
    });

    ///====================================================

    return () => chart.dispose();
    // NOTE: We intentionally exclude selection/resolution/liveToggle
    // from dependencies so the chart is not rebuilt on dropdown changes.
    // The chart will rebuild only when API-driven chart/KPI data changes
    // or when the user has generated the data (hasUserGenerated).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    primaryChartData,
    secondaryChartData,
    prirmaryIrradianceKpi,
    secondaryIrradianceKpi,
    prirmaryPowerKpi,
    secondaryPowerKpi,
    primarySuppressionData,
    secondarySuppressionData,
    primaryProductionKpiData,
    secondaryProductionKpiData,
    prirmarySpecificYieldKpi,
    secondarySpecificYieldKpi,
    prirmaryPerformanceRationKpi,
    secondaryPerformanceRationKpi,
    prirmaryDeviationKpi,
    secondaryDeviationKpi,
    prirmaryTheoreticalYieldKpi,
    secondaryTheoreticalYieldKpi,
    hasUserGenerated,
    primaryPredictedPowerData,
    secondaryPredictedPowerData
  ]);
  //===========================handle selection chnage===========================
  const handleSelectionChange = (side, field, newValue) => {
    if (liveToggle && hasUserGenerated) {
      // console.log("🔄 Selection changed - clearing auto-refresh interval");
      completeCleanup(); // Use complete cleanup instead of just interval cleanup
      setHasUserGenerated(false); // Reset until user clicks Generate again
    }

    setSelections((prev) => {
      const updatedSide = { ...prev[side], [field]: newValue };

      // Dependency reset logic
      if (field === "deviceType") {
        updatedSide.plant = [];
        updatedSide.inverters = [];
        updatedSide.params = [];
        updatedSide.kpi = [];
      } else if (field === "plant") {
        updatedSide.inverters = [];
        updatedSide.params = [];
        updatedSide.kpi = [];
      } else if (field === "inverters") {
        updatedSide.params = [];
      }

      return {
        ...prev,
        [side]: updatedSide,
      };
    });
  };


  //------------Temporary--------- Updated function to also handle live mode
  const getFilteredKpiOptions = (currentResolution, isLive = false) => {
    // Live mode mein sirf Power aur Production enable karen
    if (isLive) {
      return kpiOptions.map((option) => ({
        ...option,
        disabled: ![
          "Power",
          "Production",
          "SpecificYield",
          "Irradiance",
          "PerformanceRatio",
          "Deviation",
          "WAPDA POWER",
        ].includes(option.value),
      }));
    }

    if (currentResolution === "5 Mins") {
      // Gray out Suppression for 5-minute resolution
      return kpiOptions.map((option) =>
        option.value === "Suppression" || option.value === "Theoretical Yield" || option.value === "PredictedPower"
          ? { ...option, disabled: true }
          : option
      );
    }
    // if (currentResolution === "5 Mins") {
    //   // Gray out Suppression for 5-minute resolution
    //   return kpiOptions.map((option) =>
    //     option.value === "Suppression" ? { ...option, disabled: true } : option
    //   );
    // }
    return kpiOptions;
  };

  /**
   * Determines KPI selection mode and limit based on:
   * - Level (deviceType): plant, inverter, mppt, pv
   * - Plant selection count (single or multiple)
   * - Device selection count (single or multiple) - for inverter/mppt/pv levels
   * 
   * Rules:
   * 1. Level = Plant:
   *    - Plant = Single → KPI = Multiple (max 10)
   *    - Plant = Multiple → KPI = Single (max 1)
   * 
   * 2. Level = Inverter/MPPT/PV:
   *    - Plant = Multiple & Device = Single → KPI = Multiple (max 10)
   *    - Plant = Multiple & Device = Multiple → KPI = Single (max 1)
   *    - Plant = Single & Device = Multiple → KPI = Single (max 1)
   *    - Plant = Single & Device = Single → KPI = Multiple (max 10)
   * 
   * @param {string} level - The device type: "plant", "inverter", "mppt", "pv"
   * @param {array} plantSelection - Array of selected plant values
   * @param {array} deviceSelection - Array of selected device values (inverters)
   * @returns {{ kpiMode: "single" | "multiple", kpiLimit: 1 | 10 }}
   */
  const getKpiLimitConfig = (level, plantSelection = [], deviceSelection = []) => {
    const plantCount = Array.isArray(plantSelection) ? plantSelection.length : 0;
    const deviceCount = Array.isArray(deviceSelection) ? deviceSelection.length : 0;

    const isPlantSingle = plantCount === 1;
    const isPlantMultiple = plantCount > 1;
    const isDeviceSingle = deviceCount === 1;
    const isDeviceMultiple = deviceCount > 1;

    // Default: allow multiple KPIs (max 10)
    let kpiMode = "multiple";
    let kpiLimit = 10;

    if (level === "plant") {
      // Rule 1: Level = Plant
      if (isPlantSingle) {
        kpiMode = "multiple";
        kpiLimit = 10;
      } else if (isPlantMultiple) {
        kpiMode = "single";
        kpiLimit = 1;
      }
    } else if (level === "inverter" || level === "mppt" || level === "pv") {
      // Rules 2, 3, 4: Level = Inverter/MPPT/PV
      if (isPlantMultiple && isDeviceSingle) {
        kpiMode = "multiple";
        kpiLimit = 10;
      } else if (isPlantMultiple && isDeviceMultiple) {
        kpiMode = "single";
        kpiLimit = 1;
      } else if (isPlantSingle && isDeviceMultiple) {
        // NEW RULE: Plant = Single & Device = Multiple → KPI = Single (max 1)
        kpiMode = "single";
        kpiLimit = 1;
      } else {
        // Plant = Single & Device = Single, or no plant selected (default to multiple)
        kpiMode = "multiple";
        kpiLimit = 10;
      }
    }

    return { kpiMode, kpiLimit };
  };

  // Helper function to filter parameters based on resolution and KPI options
  const getFilteredParamsOptions = (
    paramsOptions,
    currentResolution,
    isLive = false,
    deviceType = "plant"
  ) => {
    if (isLive) {
      const hiddenParamsInLive = [
        "Suppression",
      ];

      // Disable "Production" only for the side whose deviceType is "inverter".
      // Prefer the explicit deviceType argument (per-call). Fall back to
      // selections.* only if deviceType wasn't provided.
      const effectiveDeviceType =
        deviceType ||
        selections?.primary?.deviceType?.[0] ||
        selections?.secondary?.deviceType?.[0] ||
        "plant";

      // Hide "Production" (Active Power kW) when deviceType is "inverter" and live mode is on
      if (effectiveDeviceType === "inverter") {
        hiddenParamsInLive.push("Production");
      }

      return paramsOptions.map((param) =>
        hiddenParamsInLive.includes(param.value)
          ? { ...param, disabled: true }
          : param
      );
    }


    // Step 2: General filter (NOT 5 mins/hour)
    if (currentResolution !== "5 Mins" && currentResolution !== "hour") {
      const kpiValues = kpiOptions.map((kpi) => kpi.value);

      // ✅ Allow "Deviation SY" in all resolutions (day, week, month, quarter, halfyear, year)
      return paramsOptions.filter(
        (param) =>
          kpiValues.includes(param.value) || param.value === "Deviation SY"
      );
    }

    // ✅ 3. If 5 Mins OR hour → hide "Production"
    // if (currentResolution === "5 Mins" || currentResolution === "hour") {
    //   return paramsOptions.filter((param) => param.value !== "Production");
    // }

    if (currentResolution === "5 Mins" || currentResolution === "hour") {
      const effectiveDeviceType =
        deviceType ||
        selections?.primary?.deviceType?.[0] ||
        selections?.secondary?.deviceType?.[0] ||
        "plant";

      if (
        (currentResolution === "5 Mins" || currentResolution === "hour") &&
        effectiveDeviceType === "inverter"
      ) {
        return paramsOptions.filter((param) => param.value !== "Production");
      }

      if (
        (currentResolution === "5 Mins" || currentResolution === "hour") &&
        effectiveDeviceType === "inverter"
      ) {
        return paramsOptions.filter((param) => param.value !== "Production");
      }
      // if ((currentResolution === "hour" || currentResolution === "5 Mins") && deviceOptions === "inverter") {
      //   return paramsOptions.filter((param) => param.value !== "Production");
      // }

      return paramsOptions;
    }

    // ✅ Default return
    return paramsOptions;
  };

  // ===========================Filter and hide params and kpi options===========================

  useEffect(() => {
    fetchAllPlantList();
  }, []);


  useEffect(() => {
    setSelections((prev) => {
      // Determine allowed KPI values based on current resolution/live state
      const allowedKpiOptions =
        getFilteredKpiOptions(resolution, liveToggle) || [];
      const allowedKpiValues = allowedKpiOptions
        .filter((o) => !o.disabled)
        .map((o) => o.value);

      // If deviceType is plant, trim KPI selections to allowed values; otherwise keep as-is.
      const primaryDeviceType = prev.primary?.deviceType?.[0];
      const secondaryDeviceType = prev.secondary?.deviceType?.[0];

      return {
        primary: {
          ...prev.primary,
          params: [], // ✅ Proper immutable update
          kpi:
            primaryDeviceType === "plant"
              ? Array.isArray(prev.primary.kpi)
                ? prev.primary.kpi.filter((k) => allowedKpiValues.includes(k))
                : []
              : prev.primary.kpi,
        },
        secondary: {
          ...prev.secondary,
          params: [], // ✅ Proper immutable update
          kpi:
            secondaryDeviceType === "plant"
              ? Array.isArray(prev.secondary.kpi)
                ? prev.secondary.kpi.filter((k) => allowedKpiValues.includes(k))
                : []
              : prev.secondary.kpi,
        },
      };
    });
  }, [resolution, liveToggle]);

  return (
    <div className="w-full flex flex-col items-end justify-end gap-4 mt-4">
      <div className="flex items-center justify-end gap-3 flex-wrap">
        {/* Date Picker */}

        <div className="flex items-center gap-2">
          <span className="text-sm text-white">Live Chart</span>
          <button
            onClick={() => {
              handleLiveToggle();
              // setLiveToggle((prev) => !prev);
              // reset hasUserGenerated when toggle is manually changed
              // This ensures that live polling doesn't start automatically
              // until the user clicks "Generate" after enabling live mode.
              // setHasUserGenerated(false);
            }}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${liveToggle ? "bg-blue-500" : "bg-gray-400"
              }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${liveToggle ? "translate-x-6" : "translate-x-1"
                }`}
            />
          </button>
        </div>

        {!liveToggle && (
          <>
            <div className="flex items-center gap-2">
              <label>Interval:</label>
              <div className="text-[14px] relative inline-flex min-w-[180px]">
                <DatePicker
                  selectsRange
                  startDate={startDate}
                  endDate={endDate}
                  onChange={(update) => setDateRange(update)}
                  dateFormat="yyyy-MM-dd"
                  className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] w-[200px] text-white pr-8"
                  popperPlacement="bottom-start"
                  popperClassName="z-50"
                  maxDate={subDays(new Date(), 1)}
                />
                <FaCalendarAlt className="absolute top-2 right-2 text-blue-500 pointer-events-none" />
              </div>
            </div>

            {/* Resolution dropdown */}
            <div className="flex items-center gap-2">
              <label>Resolution:</label>
              <select
                onChange={(e) => setResolution(e.target.value)}
                className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white text-[14px]"
              >
                {resolutionOptions.map((item) => (
                  <option value={item.value} key={item.value + 1}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>

      {/* //////////////////////////////////////////////////////////////// */}
      {/* ====================primary Selector====================== */}
      {/* //////////////////////////////////////////////////////////////// */}
      <div className="flex items-center gap-2 flex-wrap justify-end">
        <CustomSelectDropdown
          options={deviceOptions}
          value={selections.primary.deviceType}
          onChange={(val) =>
            handleSelectionChange("primary", "deviceType", val)
          }
          isMulti={false}
          width={0}
          label="P-Axis:"
          placeholder="Select Level"
          isSearchable={true}
        />
        {selections.primary.deviceType.length > 0 && (
          <CustomSelectDropdown
            options={plantOptions}
            value={selections.primary.plant}
            onChange={(val) => handleSelectionChange("primary", "plant", val)}
            isMulti={true}
            width={0}
            label=""
            placeholder="Select Plant(s)"
            isSearchable={true}
            maxSelections={30}
          />
        )}
        {selections.primary.plant.length > 0 &&
          selections.primary.deviceType.length > 0 &&
          selections.primary.deviceType[0] !== "plant" && (
            <CustomSelectDropdown
              options={primaryData.deviceCodeOptions}
              value={selections.primary.inverters}
              onChange={(val) =>
                handleSelectionChange("primary", "inverters", val)
              }
              isMulti={true}
              // width={primaryData.deviceCodeFieldWidth}
              label=""
              placeholder="Select Device(s)"
              isSearchable={true}
              maxSelections={30}
            />
          )}
        {selections.primary.inverters.length > 0 &&
          selections.primary.deviceType[0] !== "plant" && (() => {
            const { kpiLimit } = getKpiLimitConfig(
              selections.primary.deviceType[0],
              selections.primary.plant,
              selections.primary.inverters
            );
            return (
              <CustomSelectDropdown
                // options={primaryData.getParameters}
                options={getFilteredParamsOptions(
                  primaryData.getParameters,
                  resolution,
                  liveToggle,
                  selections.primary?.deviceType?.[0]
                )}
                value={selections.primary.params}
                onChange={(val) =>
                  handleSelectionChange("primary", "params", val)
                }
                isMulti={true}
                width={0}
                label=""
                placeholder="Select KPI(s)"
                isSearchable={true}
                maxSelections={kpiLimit}
              />
            );
          })()}
        {/* {selections.primary.deviceType[0] === "plant" && (
          <CustomSelectDropdown
            // options={kpiOptions}
            options={getFilteredKpiOptions(resolution)}
            value={selections.primary.kpi}
            onChange={(val) => handleSelectionChange("primary", "kpi", val)}
            isMulti={true}
            width={180}
            label=""
            placeholder="Select KPI's"
            isSearchable={true}
          />
        )} */}

        {selections.primary.plant.length > 0 &&
          selections.primary.deviceType[0] === "plant" && (() => {
            const { kpiLimit } = getKpiLimitConfig(
              selections.primary.deviceType[0],
              selections.primary.plant,
              selections.primary.inverters
            );
            return (
              <CustomSelectDropdown
                options={getFilteredKpiOptions(resolution, liveToggle)}
                value={selections.primary.kpi}
                onChange={(val) => handleSelectionChange("primary", "kpi", val)}
                isMulti={true}
                width={0}
                label=""
                placeholder="Select KPIs"
                isSearchable={true}
                maxSelections={kpiLimit}
              />
            );
          })()}
      </div>

      {/* ///////////////////////////////////////////////////////////// */}
      {/* ====================Secondary Selector====================== */}
      {/* ///////////////////////////////////////////////////////////// */}
      <div className="flex items-center gap-2 flex-wrap justify-end">
        <CustomSelectDropdown
          options={deviceOptions}
          value={selections.secondary.deviceType}
          onChange={(val) =>
            handleSelectionChange("secondary", "deviceType", val)
          }
          isMulti={false}
          width={0}
          label="S-Axis:"
          placeholder="Select Level"
          isSearchable={true}
        />
        {selections.secondary.deviceType.length > 0 && (
          <CustomSelectDropdown
            options={plantOptions}
            value={selections.secondary.plant}
            onChange={(val) => handleSelectionChange("secondary", "plant", val)}
            isMulti={true}
            width={0}
            label=""
            placeholder="Select Plant(s)"
            isSearchable={true}
            maxSelections={30}
          />
        )}
        {selections.secondary.plant.length > 0 &&
          selections.secondary.deviceType.length > 0 &&
          selections.secondary.deviceType[0] !== "plant" && (
            <CustomSelectDropdown
              options={secondaryData.deviceCodeOptions}
              value={selections.secondary.inverters}
              onChange={(val) =>
                handleSelectionChange("secondary", "inverters", val)
              }
              isMulti={true}
              // width={secondaryData.deviceCodeFieldWidth}
              label=""
              placeholder="Select Device(s)"
              isSearchable={true}
              maxSelections={30}
            />
          )}
        {selections.secondary.inverters.length > 0 &&
          selections.secondary.deviceType[0] !== "plant" && (() => {
            const { kpiLimit } = getKpiLimitConfig(
              selections.secondary.deviceType[0],
              selections.secondary.plant,
              selections.secondary.inverters
            );
            return (
              <CustomSelectDropdown
                // options={secondaryData.getParameters}
                options={getFilteredParamsOptions(
                  secondaryData.getParameters,
                  resolution,
                  liveToggle,
                  selections.secondary?.deviceType?.[0]
                )}
                value={selections.secondary.params}
                onChange={(val) =>
                  handleSelectionChange("secondary", "params", val)
                }
                isMulti={true}
                width={0}
                label=""
                placeholder="Select KPI(s)"
                isSearchable={true}
                maxSelections={kpiLimit}
              />
            );
          })()}
        {/* {selections.secondary.deviceType[0] === "plant" && (
          <CustomSelectDropdown
            // options={kpiOptions}
            options={getFilteredKpiOptions(resolution)}
            value={selections.secondary.kpi}
            onChange={(val) => handleSelectionChange("secondary", "kpi", val)}
            isMulti={true}
            width={180}
            label=""
            placeholder="Select KPI's"
            isSearchable={true}
          />
        )} */}
        {selections.secondary.plant.length > 0 &&
          selections.secondary.deviceType[0] === "plant" && (() => {
            const { kpiLimit } = getKpiLimitConfig(
              selections.secondary.deviceType[0],
              selections.secondary.plant,
              selections.secondary.inverters
            );
            return (
              <CustomSelectDropdown
                options={getFilteredKpiOptions(resolution, liveToggle)}
                value={selections.secondary.kpi}
                onChange={(val) => handleSelectionChange("secondary", "kpi", val)}
                isMulti={true}
                width={0}
                label=""
                placeholder="Select KPI(s)"
                isSearchable={true}
                maxSelections={kpiLimit}
              />
            );
          })()}

      </div>

      <button
        onClick={handleGenerateClick}
        disabled={isButtonDisabled || loading}
        className={`px-4 py-1 rounded w-max transition ${loading || isButtonDisabled
          ? "bg-gray-400 cursor-not-allowed"
          : "bg-blue-500 cursor-pointer text-white hover:bg-blue-600"
          }`}
      >
        Generate
      </button>
      <div
        id="main-section"
        className="w-full h-[78vh] pt-[10px] mt-[25px] !overflow-auto bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]"
      >
        {loading && (
          <div className="flex flex-col justify-center items-center h-full w-full">
            <div className="loader"></div>
            <p className="text-white mt-2 text-lg font-semibold">
              This action may take some time, please hold on...
            </p>
          </div>
        )}
        <div
          ref={chartRef}
          className={`w-full h-[90%] !mt-[40px] ${loading ? "hidden" : ""}`}
        />
      </div>
      <br />
      <br />
    </div>
  );
};

export default AnalysisSecondChart;

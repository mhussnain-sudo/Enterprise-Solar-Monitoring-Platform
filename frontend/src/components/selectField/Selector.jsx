import React from "react";
import CustomSelectDropdown from "./SelectFieldDropdown";
// import CustomSelectDropdown from "./selectField/SelectFieldDropdown";

const Selector = ({
  label,
  plantList,
  selectedPlant,
  setSelectedPlant,
  selectedDeviceType,
  setSelectedDeviceType,
  selectedInverters,
  setSelectedInverters,
  selectedParams,
  setSelectedParams,
  inverterOptions,
}) => {
  const handleInverterChange = (values) => {
    setSelectedInverters(values);
  };

  const handleParamChange = (values) => {
    setSelectedParams(values);
  };

  return (
    <div className="flex items-center justify-center gap-2">
      <label className="mr-2">{label}:</label>

      {/* Plant Selector */}
      <select
        value={selectedPlant}
        onChange={(e) => setSelectedPlant(e.target.value)}
        className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
      >
        <option value="">Select Plant...</option>
        {plantList.map((p, i) => (
          <option key={i} value={p}>
            {p.replace(/_/g, " ")}
          </option>
        ))}
      </select>

      {/* Device Type */}
      {selectedPlant && (
        <div className="flex items-center gap-2">
          <label>Device Type:</label>
          <select
            value={selectedDeviceType}
            onChange={(e) => setSelectedDeviceType(e.target.value)}
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[170px] text-[14px]"
          >
            <option value="">Select Device</option>
            <option value="plant">Plant</option>
            <option value="inverter">Inverter</option>
            <option value="mppt">MPPT</option>
            <option value="pv">PV</option>
          </select>
        </div>
      )}

      {/* Inverters */}
      {selectedDeviceType && selectedDeviceType !== "plant" && (
        <CustomSelectDropdown
          options={inverterOptions}
          value={selectedInverters}
          onChange={handleInverterChange}
          isMulti={true}
          width={205}
          label=""
          placeholder="Choose inverters..."
          isSearchable={true}
        />
      )}

      {/* Parameters */}
      {selectedInverters.length > 0 && (
        <CustomSelectDropdown
          options={inverterOptions}
          value={selectedParams}
          onChange={handleParamChange}
          isMulti={true}
          width={205}
          label=""
          placeholder="Choose Parameters..."
          isSearchable={true}
        />
      )}

      {/* KPIs */}
      {selectedDeviceType === "plant" && (
        <div className="flex items-center gap-2">
          <label>KPI's:</label>
          <select className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[170px] text-[14px]">
            <option value="">Select KPI</option>
            <option value="production">Production</option>
            <option value="generation">Generation</option>
            <option value="consumption">Consumption</option>
          </select>
        </div>
      )}
    </div>
  );
};

export default Selector;

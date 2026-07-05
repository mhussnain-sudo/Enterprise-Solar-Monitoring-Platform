'use client';

import { useState,useEffect } from "react";
import Select from "react-select";
import ActivePowerWeekAndDay from "@/components/active_power_weekandday";
import ActivePowerWeekAndHour from "@/components/active_power_weekandhour";
// import ActivePowerRidgeline from "@/components/active_power_ridgeline";
import config from "@/config";
export default function PowerAnalyticsWeekly() {
     const baseUrl = config.BASE_URL;
   const [plants, setPlants] = useState([]);
  const [selectedPlant, setSelectedPlant] = useState("Coca Cola Faisalabad");
  useEffect(() => {
    fetchPlants();
  }, []);

  const fetchPlants = async () => {
    try {
      const response = await fetch(`${baseUrl}plantname/filteredplantslist`);
      if (!response.ok) throw new Error("Failed to fetch plant list");
      const plantList = await response.json();
      setPlants(plantList);
    } catch (error) {
      console.error("Error fetching plant list:", error);
    }
  };
  const [selectedYear, setSelectedYear] = useState(2024);
  const [selectedWeeks, setSelectedWeeks] = useState([
    { label: "Week 40", value: 40 },
    { label: "Week 41", value: 41 },
    { label: "Week 42", value: 42 },
    { label: "Week 43", value: 43 },
    { label: "Week 44", value: 44 },
    { label: "Week 45", value: 45 },
  ]);

  const plantOptions = [
    { value: "Coca Cola Faisalabad", label: "Coca Cola Faisalabad" },
    { value: "Coca Cola Lahore", label: "Coca Cola Lahore" },
    { value: "Coca Cola Karachi", label: "Coca Cola Karachi" },
  ];

  const yearOptions = [2022, 2023, 2024,2025];

  const weekOptions = Array.from({ length: 53 }, (_, i) => ({
    label: `Week ${i + 1}`,
    value: i + 1,
  }));

  return (
    <div className="w-full">
      {/* 🔹 Filters */}
      <div className="flex flex-wrap items-center justify-end gap-4 text-white rounded-lg shadow-md">
        {/* Plant Dropdown */}
        <div className="flex items-center space-x-2">
          <label>Plant:</label>
          <select
          className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
          value={selectedPlant}
          onChange={(e) => setSelectedPlant(e.target.value)}
        >
          {plants.map((plant, index) => (
            <option key={index} value={plant}>
              {plant.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        </div>

        {/* Year Dropdown */}
        <div className="flex items-center space-x-2">
          <label>Year:</label>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[100px] text-[14px]"
          >
            {yearOptions.map((year) => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>
        </div>

        {/* Week Multi-select */}
        <div className="flex items-center space-x-2 min-w-[300px]">
          <label>Weeks:</label>
          <Select
            isMulti
            options={weekOptions}
            value={selectedWeeks}
            onChange={(selected) => setSelectedWeeks(selected)}
            placeholder="Select weeks"
            className="w-[700px] text-sm text-black"
            styles={{
              control: (base) => ({
                ...base,
                backgroundColor: '#0D2D42',
                color: 'white',
                borderRadius: '8px',
                border:'none',
                minHeight: '32px',
              }),
              multiValue: (base) => ({
                ...base,
                backgroundColor: '#3498db',
                color: 'white',
                borderRadius: '6px',
              }),
              multiValueLabel: (base) => ({
                ...base,
                color: 'white',
              }),
              multiValueRemove: (base) => ({
                ...base,
                color: 'white',
                ':hover': {
                  backgroundColor: '#2c80b4',
                  color: 'white',
                },
              }),
            }}
          />
        </div>
      </div>

      {/* 🔹 Charts */}
      <div className="">
        <ActivePowerWeekAndDay
          selectedOptionplant1={selectedPlant}
          selectedYear={selectedYear}
          selectedWeeks={selectedWeeks.map((w) => w.value)}
        />
        <ActivePowerWeekAndHour
          selectedOptionplant1={selectedPlant}
          selectedYear={selectedYear}
          selectedWeeks={selectedWeeks.map((w) => w.value)}
        />
        {/* <div className="col-span-2">
          <ActivePowerRidgeline />
        </div> */}
      </div>
    </div>
  );
}

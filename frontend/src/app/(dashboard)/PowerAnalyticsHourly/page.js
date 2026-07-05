'use client';

import { useState,useEffect } from 'react';
import PeakHourActivePower from '@/components/peak_hour_active_power';
import ActivePowerBusyMonday from '@/components/active_power_busymonday';
import ActivePowerHourDate from '@/components/active_power_hourdate';
import ActivePowerAllWeekday from '@/components/active_power_allweekday';
import config from "@/config";
const PowerAnalyticsHourly = () => {
   const baseUrl = config.BASE_URL;
  const [selectedOptionplant1, setSelectedOptionplant1] = useState('Coca Cola Faisalabad');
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
  return (
    <div className="w-full">

      {/* Filters */}
      <div className="flex justify-end items-center gap-4 mb-6 text-[0.9vw] text-white">
        <label htmlFor="plantSelect">Plant:</label>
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

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <PeakHourActivePower selectedOptionplant1={selectedPlant} />
        </div>
        <div>
          <ActivePowerHourDate selectedOptionplant1={selectedPlant} />
        </div>
        <div>
          <ActivePowerBusyMonday selectedOptionplant1={selectedPlant} />
        </div>
        <div>
          <ActivePowerAllWeekday selectedOptionplant1={selectedPlant} />
        </div>
      </div>
    </div>
  );
};

export default PowerAnalyticsHourly;

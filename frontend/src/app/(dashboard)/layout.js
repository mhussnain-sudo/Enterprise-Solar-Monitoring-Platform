"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Header from "@/components/header";
import Sidebar from "@/components/sidebar";
import config from "@/config";
import PlantSummary from "./PlantSummary/page";
export default function DashboardLayout({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const baseUrl = config.BASE_URL;

  const [selectedPlant, setSelectedPlant] = useState("Coca Cola Faisalabad");
  const [plants, setPlants] = useState([]);

  // ✅ Fetch Plants Only on Relevant Pages
  const fetchPlants = async () => {
    try {
      const response = await fetch(`${baseUrl}plantname/allplantslistdashboard`);
      if (!response.ok) throw new Error("Failed to fetch plant list");
      const plantList = await response.json();
      setPlants(plantList);
    } catch (error) {
      console.error("Error fetching plant list:", error);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) router.push("/login");
  }, [router]);

  useEffect(() => {
    if (pathname === "/PlantSummary") {
      fetchPlants();
    }
  }, [pathname]);

  const getTitle = () => {
    if (pathname.includes("UserManagement")) return "USER MANAGEMENT";
    if (pathname.includes("Dashboard")) return "DASHBOARD";
    if (pathname.includes("NationWide")) return "COUNTRY LEVEL";
    if (pathname.includes("PlantLevel")) return "PLANT LEVEL";
    if (pathname.includes("InvertorLevel")) return "INVERTER LEVEL";
    if (pathname.includes("SolarAnalytics")) return "SOLAR ANALYTICS";
    if (pathname.includes("TrendAnalysis")) return "TREND ANALYSIS";
    if (pathname.includes("SystemAlerter")) return "STRING LEVEL";
    if (pathname.includes("InverterAlerter")) return "INVERTER LEVEL";
    if (pathname.includes("StringClustering")) return "STRING CLUSTERING";
    if (pathname.includes("Availability")) return "AVAILABILITY REPORT";
    
    if (pathname.includes("SystemComparator")) return "SYSTEM COMPARATOR";
    if (pathname.includes("EfficiencyandTemperature")) return "EFFICIENCY & TEMPERATURE";
    if (pathname.includes("SuppressionView")) return "SUPPRESSION";
    if (pathname.includes("Settings")) return "SETTINGS";
    if (pathname.includes("Reports")) return "REPORTS";
    if (pathname.includes("PowerAnalytics")) return "Power Analytics";
    if (pathname.includes("SingleLineDiagram")) return "SINGLE LINE DIAGRAM";
    if (pathname.includes("AlarmsManagement")) return "ALARM MANAGEMENT";
    return "Dashboard";
  };

  return (
    <div className={`h-screen w-screen flex overflow-hidden bg-black`}>
      <Sidebar />
      <div className="flex flex-col flex-grow h-full ml-[90px] min-h-0 overflow-auto" id="main-section">
        <main className={`p-6 flex-grow text-white h-full`}>
          <div className="ml-[1%] grid grid-cols-12 gap-5 w-[99%] h-[95%] rounded-lg bg-black/75">
            <div className="col-span-12 flex flex-col">
              <Header
                title={getTitle()}
                pathname={pathname}
                selectedPlant={selectedPlant}
                setSelectedPlant={setSelectedPlant}
                plants={plants}
              />
              {pathname === "/PlantSummary" ? (
  <PlantSummary selectedPlant={selectedPlant} />
) : (
  children
)}

            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

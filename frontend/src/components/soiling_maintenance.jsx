"use client";
import React, { useState, useRef } from "react";
import { PiExportBold } from "react-icons/pi";
import Image from "next/image";
const data = [
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 18,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 22,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 20,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 21,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 25,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 17,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 23,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 32,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 21,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 13,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 15,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 23,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 32,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 31,
  },
  {
    date: "08-Oct-2025",
    plant: "Tripak",
    inverter: 234.87,
    mppt: 234.87,
    string: 234.87,
    pvYield: 234.87,
    financialLoss: 234.87,
    soiledDays: 13,
  },
];

function SoilingMaintenance() {
      const [selectedPlant, setSelectedPlant] = useState("");
      const tableRef = useRef();
  return (
     <>
              <div className="flex justify-between items-center space-x-2 mt-6 h-auto w-full">
                <div className="h-full w-auto flex gap-5 ">
                  <div className="flex items-center space-x-2 ">
                    <label className="text-lg">Plant Name:</label>
                    <select
                      value={selectedPlant}
                      onChange={(e) => setSelectedPlant(e.target.value)}
                      className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42]"
                    >
                      <option value="">Select Plant</option>
                      {/* {plants.map((plant, idx) => (
                      <option key={idx} value={plant}>
                        {plant}
                      </option>
                    ))} */}
                    </select>
                  </div>
    
                  <div className="flex items-center space-x-2 ">
                    <label className="text-lg">Tariff:</label>
                    <input
                      type="text"
                      name=""
                      id=""
                      className="px-2 py-1 rounded-xs border border-[#99A1B7] h-[32px] text-[#99A1B7] w-[130px] text-[14px] [&>option]:bg-[#0D2D42] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="h-full w-auto flex justify-center items-center gap-3 ">
                  <button
                    // onClick={() => {
                    //   // Build filters object and pass to AlarmTable
                    //   setFilters({
                    //     plant: selectedPlant || null,
                    //     deviceType: selectedDeviceType || null,
                    //     sn: selectedSN || null,
                    //     alarmName: selectedAlarmName || null,
                    //     alarmId: selectedAlarmId || null,
                    //     startDate: startDate || null,
                    //     endDate: endDate || null,
                    //   });
                    // }}
                    className="bg-[#0090FF] px-4 h-[32px] rounded-xs text-white hover:opacity-90 cursor-pointer"
                  >
                    Generate
                  </button>
    
                  <button
                    // onClick={() => tableRef.current?.exportToExcel()}
                    className="border-2 border-[#99A1B7] p-[6px] rounded-sm hover:opacity-90 cursor-pointer"
                  >
                    <PiExportBold size={18} />
                  </button>
                </div>
              </div>
    
              <div className="mt-6 flex justify-between items-start gap-3 h-[680px] w-full pb-5 ">
                <div className=" h-full w-[65%] flex flex-col gap-6">
                  <div className="w-full h-[20%] flex justify-between items-center space-x-4">
                    <div className="h-full w-full  bg-[#14181F]  rounded-md flex flex-col justify-center items-center gap-2 py-3">
                      <h2 className="text-[#99A1B7] text-[15px] ">
                        SOILED STRING(S)
                      </h2>
                      <p className="text-[19px]">42</p>
                    </div>
                    <div className="h-full w-full  bg-[#14181F]  rounded-md flex flex-col justify-center items-center gap-2 py-3">
                      <h2 className="text-[#99A1B7] text-[15px] ">
                        PV YIELD (kWh) LOSS
                      </h2>
                      <p className="text-[19px]">200</p>
                    </div>
                    <div className="h-full w-full  bg-[#14181F]  rounded-md flex flex-col justify-center items-center gap-2 py-3">
                      <h2 className="text-[#99A1B7] text-[15px] ">
                        FINANCIAL (PKR) LOSS
                      </h2>
                      <p className="text-[19px]">
                        {" "}
                        <span>PKR:</span> 300000{" "}
                      </p>
                    </div>
                  </div>
                  <div className="w-full h-full ">
                    <div className=" bg-[#14181F] h-full rounded-md">
                      <div className="w-full ">
                        <div className="overflow-x-auto overflow-y-auto max-h-[550px] border rounded-md border-[#99A1B740] hide-scrollbar">
                          <table className="w-full border-separate border-spacing-0 text-sm ">
                            <thead className="sticky top-0 bg-[#14181F] z-10 ">
                              <tr>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  Date
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  Plant
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  Inverter
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  MPPT
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  String
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  PV Yield (kWh) Loss
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap border-r">
                                  Financial (PKR) Loss
                                </th>
                                <th className="px-4 py-3 text-center text-[#3BA7CA] font-medium border-b border-[#99A1B740] whitespace-nowrap">
                                  Soiled Days (In Last 30)
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {data.map((row, idx) => (
                                <tr
                                  key={idx}
                                  className="hover:bg-[#162236] transition-colors"
                                >
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.date}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.plant}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.inverter}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.mppt}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.string}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.pvYield}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.financialLoss}
                                  </td>
                                  <td className="px-4 py-3 text-slate-300 border-b border-[#99A1B740] whitespace-nowrap text-center min-w-[100px]">
                                    {row.soiledDays}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
    
                <div className="bg-[#14181F] h-full w-[35%]">
                  <Image
                    src="/mant.png"
                    alt="Soiling Maintenance"
                    width={400}
                    height={400}
                    unoptimized
                    className=" w-full h-full"
                  />
                </div>
              </div>
            </>
  )
}

export default SoilingMaintenance
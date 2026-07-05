"use client";
import React, {
    useState,
    useEffect,
    useCallback,
    forwardRef,
    useImperativeHandle,
} from "react";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import * as XLSX from "xlsx-js-style";
import { saveAs } from "file-saver";

const AlarmTable = forwardRef(
    ({ filters = null, severityToggles = null, activeAlarms = [] }, ref) => {
        // Dummy data - replace this with API data in the future
        const [alarms, setAlarms] = useState(activeAlarms);
        // keep local alarms in sync when parent updates activeAlarms
        useEffect(() => {
            setAlarms(Array.isArray(activeAlarms) ? activeAlarms : []);
        }, [activeAlarms]);

        const [selectedIds, setSelectedIds] = useState(new Set());
        const [currentPage, setCurrentPage] = useState(1);
        const [timeSort, setTimeSort] = useState(null); // null, 'asc', 'desc'

        const itemsPerPage = 10;

        const toggleSelectAll = () => {
            const idsAll = new Set(sortedAlarms.map((a) => a._id));
            const allSelected =
                sortedAlarms.length > 0 &&
                sortedAlarms.every((a) => selectedIds.has(a._id));

            setSelectedIds((prev) => {
                const next = new Set(prev);
                if (allSelected) {
                    // deselect all in the current filtered list
                    idsAll.forEach((id) => next.delete(id));
                } else {
                    // select all in the current filtered list
                    idsAll.forEach((id) => next.add(id));
                }
                return next;
            });
        };

        const toggleSelect = (id) => {
            setSelectedIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
            });
        };

        const handleTimeSort = () => {
            if (timeSort === null) {
                setTimeSort("asc");
            } else if (timeSort === "asc") {
                setTimeSort("desc");
            } else {
                setTimeSort(null);
            }
        };

        // Start from the full alarms list, then apply filters
        let filteredAlarms = Array.isArray(alarms) ? alarms.slice() : [];

        // Apply parent-provided filters (if any)
        if (filters) {
            filteredAlarms = filteredAlarms.filter((a) => {
                // Plant
                if (filters.plant && a.plant !== filters.plant) return false;
                // Alarm Name (status)
                if (filters.alarmName && a.status !== filters.alarmName)
                    return false;
                // Date range (timestamp)
                if (filters.startDate || filters.endDate) {
                    const ts = new Date(a.timestamp || 0).getTime();
                    if (filters.startDate) {
                        const startTs = new Date(filters.startDate).setHours(0, 0, 0, 0);
                        if (ts < startTs) return false;
                    }
                    if (filters.endDate) {
                        const endTs = new Date(filters.endDate).setHours(23, 59, 59, 999);
                        if (ts > endTs) return false;
                    }
                }
                return true;
            });
        }

        const sortedAlarms = [...filteredAlarms].sort((a, b) => {
            if (timeSort) {
                const tA = new Date(a.timestamp || 0).getTime();
                const tB = new Date(b.timestamp || 0).getTime();
                return timeSort === "asc" ? tA - tB : tB - tA;
            }
            return 0;
        });

        // Pagination logic
        const totalPages = Math.ceil(sortedAlarms.length / itemsPerPage);
        const startIndex = (currentPage - 1) * itemsPerPage;
        const endIndex = startIndex + itemsPerPage;
        const currentAlarms = sortedAlarms.slice(startIndex, endIndex);

        const goToPage = (page) => {
            if (page >= 1 && page <= totalPages) {
                setCurrentPage(page);
            }
        };

        const getPageNumbers = () => {
            const pages = [];
            if (totalPages <= 7) {
                for (let i = 1; i <= totalPages; i++) {
                    pages.push(i);
                }
            } else {
                if (currentPage <= 3) {
                    pages.push(1, 2, 3, 4, 5, "...", totalPages);
                } else if (currentPage >= totalPages - 2) {
                    pages.push(
                        1,
                        "...",
                        totalPages - 4,
                        totalPages - 3,
                        totalPages - 2,
                        totalPages - 1,
                        totalPages
                    );
                } else {
                    pages.push(
                        1,
                        "...",
                        currentPage - 1,
                        currentPage,
                        currentPage + 1,
                        "...",
                        totalPages
                    );
                }
            }
            return pages;
        };

        const exportToExcel = () => {
            const exportData = sortedAlarms.filter(
                (a) => selectedIds.size === 0 || selectedIds.has(a._id)
            );

            const rows = exportData.map((alarm) => ({
                "Plant Name": alarm.plant || "-",
                "Inverter": alarm.inverter || "-",
                "MPPT": alarm.mppt || "-",
                "String": alarm.string || "-",
                "Alarm": alarm.status || "-",
                "Occurrence Time": alarm.timestamp || "-",
                "Operation": "Create Ticket",
            }));

            if (rows.length === 0) {
                alert("No data to export!");
                return;
            }

            // ✅ Create worksheet with centered text style
            const ws = XLSX.utils.json_to_sheet(rows);

            const range = XLSX.utils.decode_range(ws["!ref"]);
            for (let R = range.s.r; R <= range.e.r; ++R) {
                for (let C = range.s.c; C <= range.e.c; ++C) {
                    const cellRef = XLSX.utils.encode_cell({ r: R, c: C });
                    if (!ws[cellRef]) continue;

                    ws[cellRef].s = {
                        alignment: { horizontal: "center", vertical: "center" },
                        font: { name: "Arial", sz: 11 },
                    };
                }
            }

            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Alarms");

            // ✅ File name with date
            const date = new Date();
            const formattedDate = `${date.getDate().toString().padStart(2, "0")}-${(
                date.getMonth() + 1
            )
                .toString()
                .padStart(2, "0")}-${date.getFullYear()}`;

            const fileName = `Alarms_${formattedDate}.xlsx`;

            XLSX.writeFile(wb, fileName);
        };

        useImperativeHandle(ref, () => ({
            exportToExcel,
        }));

        return (
            <div
                style={{ fontFamily: "Inter" }}
                className="w-full  text-gray-300 py-5 "
            >
                <div className="overflow-x-auto rounded border border-gray-700 bg-[#1A1E276E] hide-scrollbar">
                    <table className="w-full text-sm">
                        <thead className=" border-b border-gray-700 whitespace-nowrap">
                            <tr className="text-[#3BA7CA]  ">
                                <th className="p-3 text-left font-normal  ">
                                    <input
                                        type="checkbox"
                                        checked={
                                            sortedAlarms.length > 0 &&
                                            sortedAlarms.every((a) => selectedIds.has(a._id))
                                        }
                                        onChange={toggleSelectAll}
                                        className=" ml-[1.5px]
    w-5 h-5 
    cursor-pointer 
    appearance-none          
    border border-[#9DA5B6]   
    rounded-sm                
    bg-[#1A1E276E]            
    checked:bg-blue-500      
    checked:border-blue-500   
    transition-colors duration-150
    relative
    checked:after:content-['✓']
    checked:after:absolute
    checked:after:text-white
    checked:after:text-sm
    checked:after:left-1/2
    checked:after:top-1/2
    checked:after:-translate-x-1/2
    checked:after:-translate-y-1/2
  "
                                    />
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto">
                                    Plant Name
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto">
                                    Inverter
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto">
                                    MPPT
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto">
                                    String
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto">
                                    Alarm
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto">
                                    <div
                                        className="flex items-center justify-center gap-1 cursor-pointer hover:text-white"
                                        onClick={handleTimeSort}
                                    >
                                        Occurrence Time
                                        {timeSort === null && (
                                            <ChevronsUpDown size={14} className="text-gray-500" />
                                        )}
                                        {timeSort === "asc" && (
                                            <ChevronUp size={14} className="text-blue-400" />
                                        )}
                                        {timeSort === "desc" && (
                                            <ChevronDown size={14} className="text-blue-400" />
                                        )}
                                    </div>
                                </th>
                                <th className="p-3 font-normal border-x-2 border-gray-700 text-center  min-w-36 w-auto opacity-50 cursor-not-allowed">
                                    Operation
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {currentAlarms.map((alarm, index) => (
                                <tr
                                    key={alarm._id}
                                    className="border-l-4 border-gray-800 hover:bg-[#162236] transition-colors whitespace-nowrap"
                                >
                                    <td className="p-3 border-b border-[#99A1B76E] ">
                                        <input
                                            type="checkbox"
                                            checked={selectedIds.has(alarm._id)}
                                            onChange={() => toggleSelect(alarm._id)}
                                            className="
    w-5 h-5 
    cursor-pointer 
    appearance-none          
    border border-[#9DA5B6]   
    rounded-sm                
    bg-[#1A1E276E]            
    checked:bg-blue-500      
    checked:border-blue-500   
    transition-colors duration-150
    relative
    checked:after:content-['✓']
    checked:after:absolute
    checked:after:text-white
    checked:after:text-sm
    checked:after:left-1/2
    checked:after:top-1/2
    checked:after:-translate-x-1/2
    checked:after:-translate-y-1/2
  "
                                        />
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E]">
                                        {alarm.plant || "-"}
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E]">
                                        {alarm.inverter || "-"}
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E]">
                                        {alarm.mppt || "-"}
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E]">
                                        {alarm.string || "-"}
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E]">
                                        {alarm.status || "-"}
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E]">
                                        {alarm.timestamp || "-"}
                                    </td>
                                    <td className="p-3 text-center border-b border-[#99A1B76E] opacity-50 cursor-not-allowed">
                                        <span className="text-gray-400">
                                            Create Ticket
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="flex items-center justify-between mt-4 text-sm">
                    <div className="text-white">
                        Total Entries: {sortedAlarms.length}
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            className="px-3 py-1 rounded border border-[#62727F80]  disabled:cursor-not-allowed transition-colors cursor-pointer"
                            onClick={() => goToPage(currentPage - 1)}
                            disabled={currentPage === 1}
                        >
                            &lt;
                        </button>
                        {getPageNumbers().map((page, index) =>
                            page === "..." ? (
                                <span key={`ellipsis-${index}`} className="px-2 text-[#96A7B5]">
                                    ...
                                </span>
                            ) : (
                                <button
                                    key={page}
                                    className={`px-3 py-1 rounded transition-colors cursor-pointer ${currentPage === page
                                        ? "text-[#0090FF] "
                                        : " text-[#96A7B5]"
                                        }`}
                                    onClick={() => goToPage(page)}
                                >
                                    {page}
                                </button>
                            )
                        )}
                        <button
                            className="px-3 py-1 rounded border border-[#62727F80] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                            onClick={() => goToPage(currentPage + 1)}
                            disabled={currentPage === totalPages}
                        >
                            &gt;
                        </button>
                    </div>
                </div>
            </div>
        );
    }
);

export default AlarmTable;

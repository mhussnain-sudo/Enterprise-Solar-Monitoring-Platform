"use client";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import config from "@/config";
import {
  FaChevronLeft,
  FaTachometerAlt,
  FaSitemap,
  FaProjectDiagram,
  FaChartBar,
  FaHeartbeat,
  FaChartLine,
  FaSolarPanel,
  FaBolt,
  FaUserAlt,
  FaAngleDown,
  FaSignOutAlt,
} from "react-icons/fa";
import axios from "axios";
import Swal from "sweetalert2";

const baseUrl = config.BASE_URL;

export default function Sidebar() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isProductionOpen, setIsProductionOpen] = useState(false);
  const [isHealthOpen, setIsHealthOpen] = useState(false);
  const [isPowerOpen, setIsPowerOpen] = useState(false);
  const [allowedPrivileges, setAllowedPrivileges] = useState([]);
  const pathname = usePathname();
  const router = useRouter();
  const sidebarRef = useRef(null);

  useEffect(() => {
    setIsProductionOpen(false);
    setIsHealthOpen(false);
    setIsPowerOpen(false);
    setIsExpanded(false);

    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      try {
        const parsedUser = JSON.parse(storedUser);
        if (parsedUser?.role?.privileges) {
          setAllowedPrivileges(parsedUser.role.privileges.map((p) => p.name));
        }
      } catch (e) {
        console.error("Error parsing user:", e);
      }
    }
  }, [pathname]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (sidebarRef.current && !sidebarRef.current.contains(event.target)) {
        setIsProductionOpen(false);
        setIsHealthOpen(false);
        setIsPowerOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isProductionActive =
    pathname.startsWith("/NationWide") ||
    pathname.startsWith("/PlantLevel") ||
    pathname.startsWith("/InvertorLevel");

  const isHealthActive =
    pathname.startsWith("/Health") ||
    pathname.startsWith("/EfficiencyandTemperature") ||
    pathname.startsWith("/SystemComparator") ||
    pathname.startsWith("/SystemAlerter") ||
    pathname.startsWith("/InverterAlerter") ||
    pathname.startsWith("/StringClustering") ||
    pathname.startsWith("/Availability") ||
    pathname.startsWith("/PlantAlerter") ||
    pathname.startsWith("/StringAlerter");

  const isPowerActive =
    pathname.startsWith("/PowerAnalytics") ||
    pathname.startsWith("/PowerAnalyticsWeekly") ||
    pathname.startsWith("/PowerAnalyticsHourly");

  const handleLogout = async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      Swal.fire({
        icon: "error",
        title: "Already Logged Out",
        text: "No active session found.",
        background: "#222D3B",
        color: "#ffffff",
      });
      return;
    }

    try {
      await axios.post(
        `${baseUrl}auth/logout`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      localStorage.removeItem("token");
      localStorage.removeItem("user");

      Swal.fire({
        icon: "success",
        title: "Logged Out",
        text: "You have been logged out successfully.",
        background: "#222D3B",
        color: "#ffffff",
        showConfirmButton: false,
        timer: 1500,
      });

      setTimeout(() => router.push("/login"), 1500);
    } catch (error) {
      Swal.fire({
        icon: "error",
        title: "Logout Failed",
        text: error?.response?.data?.message || "Something went wrong!",
        background: "#222D3B",
        color: "#ffffff",
      });
    }
  };

  const closeAllMenus = () => {
    setIsProductionOpen(false);
    setIsHealthOpen(false);
    setIsPowerOpen(false);
  };

  return (
    <aside
      ref={sidebarRef}
      className={`fixed top-4 left-3 h-[95vh] ${
        isExpanded ? "w-60" : "w-[90px]"
      } bg-[#0D2D42] rounded-2xl p-5 flex flex-col items-center transition-all duration-300 ease-in-out z-[9999] shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]`}
    >
      <div className="border-t border-gray-500 w-full my-2" />

      <button
        className="text-white bg-[#0D2D42] rounded-xl p-2"
        onClick={() => setIsExpanded((v) => !v)}
        aria-label={isExpanded ? "Collapse" : "Expand"}
      >
        <FaChevronLeft
          className={`text-lg transition-transform duration-300 ${
            isExpanded ? "" : "rotate-180"
          }`}
        />
      </button>

      <div className="border-t border-gray-500 w-full my-2" />

      <nav
        className={`flex justify-center ${
          isExpanded ? "" : "items-center"
        } flex-col w-full space-y-1 relative`}
      >
        {allowedPrivileges.includes("Dashboard") && (
          <SidebarItem
            icon={FaTachometerAlt}
            text="Dashboard"
            href="/PlantSummary"
            isExpanded={isExpanded}
            active={pathname === "/PlantSummary"}
            onClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("Production") && (
          <SidebarGroup
            isExpanded={isExpanded}
            isOpen={isProductionOpen}
            setIsOpen={setIsProductionOpen}
            icon={FaSitemap}
            title="Production"
            active={isProductionActive}
            links={[
              { text: "Country Level", href: "/NationWide" },
              { text: "Plant Level", href: "/PlantLevel" },
              { text: "Inverter Level", href: "/InvertorLevel" },
            ]}
            pathname={pathname}
            onLinkClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("Health") && (
          <SidebarGroup
            isExpanded={isExpanded}
            isOpen={isHealthOpen}
            setIsOpen={setIsHealthOpen}
            icon={FaHeartbeat}
            title="Health"
            active={isHealthActive}
            links={[
              { text: "Availability", href: "/Availability" },
              {
                text: "Variance Analysis",
                children: [
                  { text: "- Inverter Level", href: "/InverterAlerter" },
                  { text: "- String Level", href: "/SystemAlerter" },
                ],
              },
              // SIBLINGS at same level (no indent)
              { text: "String Clustering", href: "/StringClustering" },
              // { text: "System Comparator", href: "/SystemComparator" },
              // { text: "Efficiency & Temperature", href: "/EfficiencyandTemperature" },
            ]}
            pathname={pathname}
            onLinkClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("SLD") && (
          <SidebarItem
            icon={FaProjectDiagram}
            text="SLD"
            href="/SingleLineDiagram"
            isExpanded={isExpanded}
            active={pathname === "/SingleLineDiagram"}
            onClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("Suppression") && (
          <SidebarItem
            icon={FaChartBar}
            text="Suppression"
            href="/SuppressionView"
            isExpanded={isExpanded}
            active={pathname === "/SuppressionView"}
            onClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("Analysis") && (
          <SidebarItem
            icon={FaChartLine}
            text="Analysis"
            href="/TrendAnalysis"
            isExpanded={isExpanded}
            active={pathname === "/TrendAnalysis"}
            onClick={closeAllMenus}
          />
        )}

        {/* {allowedPrivileges.includes("AlarmsManagement") && ( */}
        {allowedPrivileges.includes("Alarm Management") && (
          <SidebarItem
            icon={FaChartLine}
            text="Alarms Management"
            href="/AlarmsManagement"
            isExpanded={isExpanded}
            active={pathname === "/AlarmsManagement"}
            onClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("Power Analytics") && (
          <SidebarGroup
            isExpanded={isExpanded}
            isOpen={isPowerOpen}
            setIsOpen={setIsPowerOpen}
            icon={FaBolt}
            title="Power Analytics"
            active={isPowerActive}
            links={[
              { text: "Summary", href: "/PowerAnalytics" },
              { text: "Weekly", href: "/PowerAnalyticsWeekly" },
              { text: "Hourly", href: "/PowerAnalyticsHourly" },
            ]}
            pathname={pathname}
            onLinkClick={closeAllMenus}
          />
        )}

        {allowedPrivileges.includes("User Management") && (
          <SidebarItem
            icon={FaUserAlt}
            text="User Management"
            href="/UserManagement"
            isExpanded={isExpanded}
            active={pathname === "/UserManagement"}
            onClick={closeAllMenus}
          />
        )}

        <button
          onClick={handleLogout}
          className="flex justify-center items-center gap-3 text-white px-3 py-3 rounded-md transition w-full cursor-pointer bg-[#bf4a63]"
        >
          <FaSignOutAlt className="text-lg" />
          {isExpanded && <span className="text-xs">Logout</span>}
        </button>
      </nav>

      <div className="flex-grow" />
    </aside>
  );
}

/* -----------------------
 * SidebarItem (JS)
 * ----------------------*/
function SidebarItem({
  icon: Icon,
  text,
  href,
  isExpanded,
  active,
  isSubmenu = false,
  inPopover = false, // NEW
  onClick,
}) {
  const baseText = "text-xs";

  // padding rules:
  // - popout siblings: no left indent
  // - popout children: small indent
  // - expanded siblings: same as header
  // - expanded children: indent
  const pad = isSubmenu
    ? `${inPopover ? "pl-6" : "pl-6"} py-2`
    : inPopover
      ? "px-2 py-2" // <- popout siblings flush left
      : isExpanded
        ? "px-3 py-3 pl-3"
        : "px-1 py-2";

  return (
    <Link href={href} passHref>
      <div
        onClick={onClick}
        className={`flex ${
          !isExpanded
            ? "flex-col items-center justify-center text-center"
            : "flex-row items-center justify-start"
        } text-white rounded-md transition w-full cursor-pointer ${pad} ${
          active ? "text-[#bf4a63]" : "text-white"
        }`}
      >
        {Icon && (
          <Icon
            className={`text-base ${active ? "text-[#bf4a63]" : "text-white"}`}
          />
        )}
        {isExpanded ? (
          <span
            className={`${baseText} ml-3 ${active ? "text-[#bf4a63]" : "text-white"} leading-none`}
          >
            {text}
          </span>
        ) : (
          <span className={`${baseText} mt-1 leading-tight break-words w-full`}>
            {text}
          </span>
        )}
      </div>
    </Link>
  );
}

/* -----------------------
 * SidebarGroup (JS)
 * Only children of items with "children" are indented.
 * Sibling links stay flush at the same starting point.
 * ----------------------*/
function SidebarGroup({
  icon: Icon,
  title,
  links,
  isExpanded,
  isOpen,
  setIsOpen,
  active,
  pathname,
  onLinkClick,
}) {
  const [openSubs, setOpenSubs] = useState({});

  // header padding = same as SidebarItem siblings
  const headerPad = isExpanded ? "px-3 py-3 pl-3" : "px-1 py-2";

  return (
    <div className="relative">
      <div
        className={`flex ${
          isExpanded
            ? "flex-row items-center justify-start"
            : "flex-col items-center justify-center"
        } ${headerPad} text-white rounded-md transition w-full cursor-pointer ${active ? "text-[#bf4a63]" : ""}`}
        onClick={() => setIsOpen(!isOpen)}
      >
        <Icon
          className={`text-base ${active ? "text-[#bf4a63]" : "text-white"}`}
        />
        {isExpanded ? (
          <span
            className={`text-xs ml-3 ${active ? "text-[#bf4a63]" : "text-white"}`}
          >
            {title}
          </span>
        ) : (
          <span className="text-[10px] mt-1 leading-tight text-center">
            {title}
          </span>
        )}
        {isExpanded && (
          <FaAngleDown
            className={`ml-auto transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        )}
      </div>

      <div
        className={`${
          isExpanded
            ? "mt-1" // keep flush when expanded
            : "absolute left-[80px] top-0 bg-[#04192b] p-2 border-l-4 border-[#bf4a63] rounded-lg w-[220px] shadow-lg"
        } ${isOpen ? "block" : "hidden"}`}
      >
        {links.map((link, index) => {
          const hasChildren =
            Array.isArray(link.children) && link.children.length > 0;

          if (!hasChildren) {
            return (
              <SidebarItem
                key={`${link.text}-${index}`}
                text={link.text}
                href={link.href}
                isExpanded={true}
                active={pathname === link.href}
                isSubmenu={false}
                inPopover={!isExpanded} // <- IMPORTANT
                onClick={onLinkClick}
              />
            );
          }

          const anyChildActive = link.children.some((c) => pathname === c.href);
          const open = openSubs[index] ?? anyChildActive;

          return (
            <div key={`${link.text}-${index}`} className="w-full">
              {/* parent row (e.g., System Alerter) */}
              <div
                className={`flex items-center w-full px-3 py-2 rounded-md cursor-pointer
    ${isExpanded ? "pl-6" : "pl-5"} 
    ${anyChildActive ? "text-[#bf4a63]" : "text-white"}`}
                onClick={() => setOpenSubs((p) => ({ ...p, [index]: !open }))}
              >
                {/* Make the label take remaining space so the chevron pins to the far right */}
                <span className="text-xs flex-1">{link.text}</span>
                <FaAngleDown
                  className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
                />
              </div>

              {/* children (indented) */}
              <div className={`${open ? "block" : "hidden"}`}>
                {link.children.map((child, cIdx) => (
                  <SidebarItem
                    key={`${index}-${cIdx}`}
                    text={child.text}
                    href={child.href}
                    isExpanded={true}
                    active={pathname === child.href}
                    isSubmenu={true}
                    inPopover={!isExpanded} // <- children inside popout still get indent
                    onClick={onLinkClick}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

"use client";
import { useState, useRef, useEffect } from "react";

const CustomSelectDropdown = ({
  options,
  value = [],
  onChange,
  isMulti = false,
  width = 250,
  label = "",
  placeholder = "Select...",
  isSearchable = true,
  maxSelections = null, // New prop: null means unlimited, otherwise limits selections
  dynamicWidth = true, // New prop: enable/disable dynamic width based on options
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [calculatedWidth, setCalculatedWidth] = useState(width);
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);
  const measureRef = useRef(null);

  // Calculate dynamic width based on the longest option label
  useEffect(() => {
    if (!dynamicWidth || !options || options.length === 0) {
      setCalculatedWidth(width);
      return;
    }

    // Create a temporary span to measure text width
    const measureSpan = document.createElement("span");
    measureSpan.style.visibility = "hidden";
    measureSpan.style.position = "absolute";
    measureSpan.style.whiteSpace = "nowrap";
    measureSpan.style.fontSize = "14px";
    measureSpan.style.fontFamily = "inherit";
    document.body.appendChild(measureSpan);

    // Find the longest option label
    let maxWidth = width;
    options.forEach((option) => {
      measureSpan.textContent = option.label;
      const textWidth = measureSpan.offsetWidth;
      // Add padding for checkbox (if multi), clear button, dropdown arrow, and padding
      const extraPadding = isMulti ? 80 : 70; // checkbox extra 20px padding
      const totalWidth = textWidth + extraPadding;
      if (totalWidth > maxWidth) {
        maxWidth = totalWidth;
      }
    });

    document.body.removeChild(measureSpan);
    setCalculatedWidth(maxWidth);
  }, [options, width, dynamicWidth, isMulti]);

  const filteredOptions = options.filter((option) =>
    option.label.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Ensure value is always an array of strings
  const safeValue = Array.isArray(value) ? value : [];

  // Get selected options for display
  const selectedOptions = options.filter((option) =>
    safeValue.includes(option.value)
  );

  // Handle click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
        setSearchTerm("");
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Focus input when dropdown opens
  useEffect(() => {
    if (isOpen && isSearchable && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen, isSearchable]);

  // Handle option selection - return array of strings (values)
  // const handleOptionClick = (option) => {
  //   if (isMulti) {
  //     const exists = safeValue.includes(option.value);
  //     const newValues = exists
  //       ? safeValue.filter((v) => v !== option.value)
  //       : [...safeValue, option.value];
  //     onChange(newValues);
  //   } else {
  //     onChange([option.value]);
  //     setIsOpen(false);
  //     setSearchTerm("");
  //   }
  // };
  const handleOptionClick = (option) => {
    if (option.disabled) return; // Prevent selection of disabled options

    if (isMulti) {
      const exists = safeValue.includes(option.value);

      // If trying to add and maxSelections is reached, block selection
      if (!exists && maxSelections !== null && safeValue.length >= maxSelections) {
        return; // Don't allow more selections
      }

      const newValues = exists
        ? safeValue.filter((v) => v !== option.value)
        : [...safeValue, option.value];
      onChange(newValues);
    } else {
      onChange([option.value]);
      setIsOpen(false);
      setSearchTerm("");
    }
  };

  // Handle keyboard navigation
  const handleKeyDown = (e) => {
    if (!isOpen && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setIsOpen(true);
      return;
    }

    if (!isOpen) return;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setFocusedIndex((prev) =>
          prev < filteredOptions.length - 1 ? prev + 1 : prev
        );
        break;
      case "ArrowUp":
        e.preventDefault();
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : 0));
        break;
      case "Enter":
        e.preventDefault();
        if (focusedIndex >= 0 && focusedIndex < filteredOptions.length) {
          handleOptionClick(filteredOptions[focusedIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setIsOpen(false);
        setSearchTerm("");
        break;
    }
  };

  // Remove individual selection
  const handleRemove = (optionValue, e) => {
    e.stopPropagation();
    const newValues = safeValue.filter((v) => v !== optionValue);
    onChange(newValues);
  };

  // Clear all selections
  const handleClearAll = (e) => {
    e.stopPropagation();
    onChange([]);
  };

  // Toggle dropdown
  const toggleDropdown = () => {
    setIsOpen(!isOpen);
    if (!isOpen) {
      setSearchTerm("");
      setFocusedIndex(-1);
    }
  };

  return (
    <div className="flex items-center gap-2 justify-center">
      {label && <span className="text-white text-[14px]">{label}</span>}

      <div
        ref={dropdownRef}
        className="relative"
        style={{ width: "auto", minWidth: `${calculatedWidth}px` }}
      >
        {/* Control */}
        <div
          className={`flex items-center justify-between bg-[#0D2D42] border rounded min-h-[32px] cursor-pointer transition-colors ${isOpen ? "border-[#145c9e]" : "border-[#0D2D42]"
            } hover:border-[#145c9e]`}
          onClick={toggleDropdown}
          onKeyDown={handleKeyDown}
          tabIndex={0}
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
        >
          {/* Value Container */}
          <div className="flex items-center flex-1 px-2 py-1 gap-2 overflow-hidden relative">
            {selectedOptions.length === 0 && (
              <span className="text-[#9ca3af] text-[14px]">{placeholder}</span>
            )}

            {selectedOptions.length > 0 && (
              <>
                <span className="text-white text-[14px] whitespace-nowrap truncate">
                  {selectedOptions[0].label}
                </span>
                {selectedOptions.length > 1 && (
                  <span className="bg-[#074b7c] px-2 py-1 rounded-full text-white text-xs font-medium whitespace-nowrap">
                    +{selectedOptions.length - 1}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Indicators */}
          <div className="flex items-center">
            {/* Clear Indicator */}
            {selectedOptions.length > 0 && (
              <button
                onClick={handleClearAll}
                className="text-[#9ca3af] hover:text-[#ff4d4d] px-2 transition-colors"
                aria-label="Clear all"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M12 4L4 12M4 4L12 12"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )}

            {/* Separator */}
            <div className="w-px h-4 bg-[#374151] mx-1" />

            {/* Dropdown Indicator */}
            <div className="text-[#9ca3af] hover:text-white px-2 transition-colors">
              <svg
                className={`transition-transform duration-200 ${isOpen ? "rotate-180" : "rotate-0"
                  }`}
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M4 6L8 10L12 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Dropdown Menu */}
        {isOpen && (
          <div
            className="absolute top-full left-0 right-0 mt-1 bg-[#0D2D42] overflow-x-hidden rounded shadow-lg z-[9999] dropdownscrollbar max-h-[250px] overflow-y-auto"
            role="listbox"
          >
            {isSearchable && (
              <div className="p-2 border-b border-[#374151] sticky top-0 bg-[#0D2D42] z-10">
                <input
                  ref={inputRef}
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-[#1a3a52] text-white text-[14px] px-3 py-2 rounded-md outline-none border border-[#374151] focus:border-[#145c9e] transition-colors"
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Type to search..."
                  style={{ caretColor: "white" }}
                />
              </div>
            )}

            <div className="p-1">
              {filteredOptions.length === 0 ? (
                <div className="text-[#9ca3af] text-[14px] p-2 text-center">
                  No options found
                </div>
              ) : (
                filteredOptions
                  // Filter out options that have disabled: true (completely remove them)
                  .filter((option) => !option.disabled)
                  .map((option, index) => {
                    const isSelected = safeValue.includes(option.value);
                    const isFocused = index === focusedIndex;
                    // Disable only if maxSelections reached and this option is not selected
                    const isMaxReached = maxSelections !== null && safeValue.length >= maxSelections;
                    const isDisabled = isMulti && isMaxReached && !isSelected;

                    return (
                      <div
                        key={option.value}
                        className={`flex items-center p-2 rounded cursor-pointer transition-all ${isDisabled
                          ? "opacity-50 cursor-not-allowed bg-transparent"
                          : isSelected
                            ? "bg-[#074b7c]"
                            : isFocused
                              ? "bg-[#145c9e]"
                              : "hover:bg-[#145c9e]"
                          }`}
                        onClick={() => !isDisabled && handleOptionClick(option)}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={isDisabled}
                      >
                        {isMulti && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            readOnly
                            disabled={isDisabled}
                            className={`mr-3 w-4 h-4 rounded border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] transition-all ${isDisabled
                              ? "cursor-not-allowed opacity-50"
                              : "cursor-pointer"
                              }`}
                          />
                        )}
                        <label
                          className={`text-[14px] whitespace-nowrap ${isDisabled
                            ? "text-[#6b7280] cursor-not-allowed"
                            : isSelected
                              ? "text-white font-bold"
                              : "text-white font-normal"
                            } ${isDisabled ? "" : "cursor-pointer"}`}
                        >
                          {option.label}
                        </label>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CustomSelectDropdown;

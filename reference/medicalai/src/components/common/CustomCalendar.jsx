import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, RotateCcw, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * Helper to get today's date formatted as YYYY-MM-DD
 */
export function getTodayDateString() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format a YYYY-MM-DD date string into human readable format like "Nov 18, 2026"
 */
export function formatDateForDisplay(dateStr) {
  if (!dateStr || dateStr === 'ALL') return 'All Dates';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dateObj = new Date(y, m, d);
    if (!isNaN(dateObj.getTime())) {
      return dateObj.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }
  return dateStr;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAY_HEADERS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Custom-designed minimalist Calendar & Date Filter component.
 * Replaces stock HTML <input type="date"> with a tailor-made dropdown calendar.
 */
export default function CustomCalendar({
  selectedDate = getTodayDateString(),
  onChange,
  activeDates = [],
  dateCounts = {},
  allowAllDates = true,
  minDate = null,
  fullWidth = false,
  className = '',
  renderTrigger = null,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const popoverRef = useRef(null);
  const [popoverCoords, setPopoverCoords] = useState(null);

  const todayStr = useMemo(() => getTodayDateString(), []);
  const isSelectedToday = selectedDate === todayStr;
  const isAllDates = selectedDate === 'ALL';
  const isPrevDayDisabled = Boolean(minDate && selectedDate && selectedDate <= minDate);

  // Determine initial browsing month & year
  const getInitialYearMonth = () => {
    if (selectedDate && selectedDate !== 'ALL') {
      const parts = selectedDate.split('-');
      if (parts.length === 3) {
        return {
          year: parseInt(parts[0], 10),
          month: parseInt(parts[1], 10) - 1,
        };
      }
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  };

  const [viewDate, setViewDate] = useState(getInitialYearMonth);

  // Calculate fixed viewport coordinates for calendar dropdown
  const calculateCoords = useCallback(() => {
    if (!containerRef.current) return null;
    const rect = containerRef.current.getBoundingClientRect();
    const popoverWidth = 288; // 18rem
    const popoverHeight = 315;

    // Viewport-constrained horizontal position
    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - 12) {
      left = Math.max(12, rect.right - popoverWidth);
    }
    if (left < 12) {
      left = 12;
    }

    // Viewport-constrained vertical position
    const spaceBelow = window.innerHeight - rect.bottom;
    let top = rect.bottom + 6;
    if (spaceBelow < popoverHeight && rect.top > popoverHeight) {
      top = rect.top - popoverHeight - 6;
    }

    return { top, left };
  }, []);

  const handleToggle = () => {
    if (!isOpen) {
      const coords = calculateCoords();
      if (coords) setPopoverCoords(coords);
      setViewDate(getInitialYearMonth());
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  // Sync position on window resize, scroll, and handle outside click
  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      const coords = calculateCoords();
      if (coords) setPopoverCoords(coords);
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    const handleClickOutside = (event) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target) &&
        popoverRef.current &&
        !popoverRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, calculateCoords]);

  // Step day helper (-1 or +1)
  const handleStepDay = (deltaDays) => {
    let baseDate = selectedDate;
    if (!baseDate || baseDate === 'ALL') {
      baseDate = todayStr;
    }
    const parts = baseDate.split('-');
    if (parts.length === 3) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      const target = new Date(y, m, d);
      target.setDate(target.getDate() + deltaDays);

      const nextY = target.getFullYear();
      const nextM = String(target.getMonth() + 1).padStart(2, '0');
      const nextD = String(target.getDate()).padStart(2, '0');
      const nextDateStr = `${nextY}-${nextM}-${nextD}`;

      if (minDate && nextDateStr < minDate) {
        return;
      }
      onChange?.(nextDateStr);
    }
  };

  const isPrevMonthDisabled = useMemo(() => {
    if (!minDate) return false;
    const parts = minDate.split('-');
    if (parts.length === 3) {
      const minY = parseInt(parts[0], 10);
      const minM = parseInt(parts[1], 10) - 1;
      return viewDate.year < minY || (viewDate.year === minY && viewDate.month <= minM);
    }
    return false;
  }, [minDate, viewDate]);

  const handleStepMonth = (deltaMonth) => {
    if (deltaMonth < 0 && isPrevMonthDisabled) return;
    setViewDate((prev) => {
      let newM = prev.month + deltaMonth;
      let newY = prev.year;
      if (newM < 0) {
        newM = 11;
        newY -= 1;
      } else if (newM > 11) {
        newM = 0;
        newY += 1;
      }
      return { year: newY, month: newM };
    });
  };

  // Generate grid days for current month view
  const { daysInMonth, startDayOffset, daysList } = useMemo(() => {
    const totalDays = new Date(viewDate.year, viewDate.month + 1, 0).getDate();
    const startDay = new Date(viewDate.year, viewDate.month, 1).getDay();

    const list = [];
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${viewDate.year}-${String(viewDate.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isPast = minDate ? dateStr < minDate : false;
      list.push({
        day: d,
        dateStr,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
        isDisabled: isPast,
        count: dateCounts[dateStr] || (activeDates.includes(dateStr) ? 1 : 0),
      });
    }

    return {
      daysInMonth: totalDays,
      startDayOffset: startDay,
      daysList: list,
    };
  }, [viewDate, selectedDate, todayStr, activeDates, dateCounts, minDate]);

  const handleSelectDate = (dateStr) => {
    if (minDate && dateStr !== 'ALL' && dateStr < minDate) {
      return;
    }
    onChange?.(dateStr);
    setIsOpen(false);
  };

  const isFullWidth = fullWidth || className.includes('w-full');

  return (
    <div ref={containerRef} className={`relative select-none ${isFullWidth ? 'w-full block' : 'inline-flex items-center'} ${className}`}>
      {renderTrigger ? (
        renderTrigger({ onClick: handleToggle, isOpen })
      ) : (
        /* ── Outer Date Navigation Pill ── */
        <div className={`flex items-center gap-1 bg-[#F8FAFC] p-1 rounded-lg border border-[#DCE2EA] text-xs shadow-2xs ${isFullWidth ? 'w-full justify-between' : ''}`}>
          {/* Previous Day Step */}
          <button
            type="button"
            disabled={isPrevDayDisabled}
            onClick={() => !isPrevDayDisabled && handleStepDay(-1)}
            className={`p-1.5 rounded-md transition-colors ${
              isPrevDayDisabled
                ? 'opacity-25 cursor-not-allowed text-[#CBD5E1]'
                : 'text-[#637188] hover:text-[#16233B] hover:bg-white cursor-pointer'
            }`}
            title={isPrevDayDisabled ? 'Past dates unavailable' : 'Previous day'}
            aria-label="Previous day"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {/* Main Date Display & Popover Trigger (Fixed width or full-width, zero badges) */}
          <button
            type="button"
            onClick={handleToggle}
            className={`${isFullWidth ? 'flex-1' : 'w-[120px]'} inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-semibold bg-white text-[#16233B] hover:bg-[#F1F5F9] transition-all cursor-pointer shadow-2xs shrink-0`}
            title="Click to open calendar and select date"
          >
            <CalendarIcon className="w-3.5 h-3.5 text-[#1D3463] shrink-0" />
            <span className="truncate">{isAllDates ? 'All Dates' : formatDateForDisplay(selectedDate)}</span>
          </button>

          {/* Next Day Step */}
          <button
            type="button"
            onClick={() => handleStepDay(1)}
            className="p-1.5 rounded-md text-[#637188] hover:text-[#16233B] hover:bg-white transition-colors cursor-pointer"
            title="Next day"
            aria-label="Next day"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ── Custom-Designed Calendar Dropdown Popover (Portaled to document.body, free of all div boundaries) ── */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isOpen && popoverCoords && (
              <motion.div
                ref={popoverRef}
                style={{
                  position: 'fixed',
                  top: `${popoverCoords.top}px`,
                  left: `${popoverCoords.left}px`,
                  zIndex: 99999,
                }}
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="w-72 max-w-[calc(100vw-2rem)] bg-white border border-[#DCE2EA] rounded-xl shadow-2xl p-3 text-[#16233B]"
              >
            {/* Popover Header: Month Navigator */}
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#F1F5F9]">
              <button
                type="button"
                disabled={isPrevMonthDisabled}
                onClick={() => !isPrevMonthDisabled && handleStepMonth(-1)}
                className={`p-1 rounded-md transition-colors ${
                  isPrevMonthDisabled
                    ? 'opacity-25 cursor-not-allowed text-[#CBD5E1]'
                    : 'text-[#637188] hover:text-[#16233B] hover:bg-[#F8FAFC] cursor-pointer'
                }`}
                title={isPrevMonthDisabled ? 'Past months unavailable' : 'Previous month'}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="text-xs font-bold text-[#16233B]">
                {MONTH_NAMES[viewDate.month]} {viewDate.year}
              </div>

              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                className="p-1 rounded-md text-[#637188] hover:text-[#16233B] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                title="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday Column Headers */}
            <div className="grid grid-cols-7 gap-1 text-center mb-1">
              {WEEKDAY_HEADERS.map((dayName) => (
                <div
                  key={dayName}
                  className="text-[10.5px] font-semibold text-[#94A3B8] py-1"
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {/* Empty leading cells for month alignment */}
              {Array.from({ length: startDayOffset }).map((_, idx) => (
                <div key={`empty-${idx}`} className="w-8 h-8" />
              ))}

              {/* Day Cells */}
              {daysList.map(({ day, dateStr, isToday, isSelected, count, isDisabled }) => {
                return (
                  <button
                    key={dateStr}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => !isDisabled && handleSelectDate(dateStr)}
                    className={`relative w-8 h-8 rounded-lg text-xs font-medium flex flex-col items-center justify-center transition-all ${
                      isDisabled
                        ? 'opacity-25 cursor-not-allowed text-[#94A3B8] pointer-events-none'
                        : isSelected
                        ? 'bg-[#1D3463] text-white font-bold shadow-xs cursor-pointer'
                        : isToday
                        ? 'bg-[#E7EEFE] text-[#154CC1] font-semibold hover:bg-[#D5E3FC] cursor-pointer'
                        : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#16233B] cursor-pointer'
                    }`}
                    title={
                      isDisabled
                        ? 'Past date unavailable'
                        : count > 0
                        ? `${dateStr} (${count} scheduled)`
                        : dateStr
                    }
                  >
                    <span className="leading-none">{day}</span>
                    {/* Activity indicator dot */}
                    {count > 0 && !isSelected && !isDisabled && (
                      <span className="w-1 h-1 rounded-full bg-[#246BFD] mt-0.5" />
                    )}
                    {count > 0 && isSelected && !isDisabled && (
                      <span className="w-1 h-1 rounded-full bg-white/80 mt-0.5" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Popover Footer: Quick Shortcuts */}
            <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => handleSelectDate(todayStr)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  isSelectedToday
                    ? 'bg-[#F1F5F9] text-[#16233B]'
                    : 'text-[#154CC1] hover:bg-[#E7EEFE]'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Jump to Today</span>
              </button>

              {allowAllDates && (
                <button
                  type="button"
                  onClick={() => handleSelectDate('ALL')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    isAllDates
                      ? 'bg-[#16233B] text-white'
                      : 'text-[#637188] hover:text-[#16233B] hover:bg-[#F1F5F9]'
                  }`}
                >
                  All Dates
                </button>
              )}
            </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

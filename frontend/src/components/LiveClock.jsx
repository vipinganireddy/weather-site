import React, { useState, useEffect } from 'react';
import { formatClockTime12h } from '../utils/timeFormat';

/**
 * @param {{ timezone?: string, className?: string, style?: import('react').CSSProperties }} props
 */
function LiveClockBase({ timezone = undefined, className = '', style = undefined }) {
  const [timeStr, setTimeStr] = useState(() => formatClockTime12h(new Date(), timezone));

  useEffect(() => {
    const id = setInterval(() => {
      setTimeStr(formatClockTime12h(new Date(), timezone));
    }, 1000);
    return () => clearInterval(id);
  }, [timezone]);

  return (
    <span className={`tabular-nums ${className}`} style={style}>
      {timeStr}
    </span>
  );
}

const LiveClock = React.memo(LiveClockBase);

export default LiveClock;

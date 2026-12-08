export function getWeatherTheme(weather) {
  const c = weather?.current || {};
  const d = weather?.diurnal_phase || {};
  const temp = Number(c.temp ?? 22);
  const code = Number(c.weather_code ?? 0);
  const slug = c.condition_slug || 'clear-day';
  const phase = d.code || (c.is_day ? 'AFTERNOON' : 'NIGHT');
  const isDay = c.is_day === 1;

  // Cold / Snow (< 8°C or snow)
  if (slug === 'snow' || (code >= 71 && code <= 77) || code === 85 || code === 86 || temp < 8) {
    return {
      key: 'cold',
      accent1: '#67E8F9',
      accent2: '#60A5FA',
      glowColor: 'rgba(103, 232, 249, 0.22)',
      cardBorderHover: 'rgba(103, 232, 249, 0.30)',
      badgeBg: 'rgba(103, 232, 249, 0.14)',
    };
  }

  // Rain / Drizzle / Storm
  if (
    slug === 'rain' ||
    slug === 'thunderstorm' ||
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 99)
  ) {
    return {
      key: 'storm',
      accent1: '#2DD4BF',
      accent2: '#8B5CF6',
      glowColor: 'rgba(45, 212, 191, 0.22)',
      cardBorderHover: 'rgba(59, 130, 246, 0.34)',
      badgeBg: 'rgba(45, 212, 191, 0.14)',
    };
  }

  // Hot (> 33°C)
  if (temp > 33) {
    return {
      key: 'hot',
      accent1: '#F59E0B',
      accent2: '#F97316',
      glowColor: 'rgba(245, 158, 11, 0.24)',
      cardBorderHover: 'rgba(249, 115, 22, 0.32)',
      badgeBg: 'rgba(245, 158, 11, 0.16)',
    };
  }

  // Golden Hour / Sunset / Dawn
  if (phase === 'EVENING' || phase === 'DAWN') {
    return {
      key: 'golden',
      accent1: '#FB923C',
      accent2: '#F43F5E',
      glowColor: 'rgba(251, 146, 60, 0.24)',
      cardBorderHover: 'rgba(244, 63, 94, 0.30)',
      badgeBg: 'rgba(251, 146, 60, 0.16)',
    };
  }

  // Clear Night / Dusk
  if (!isDay || phase === 'NIGHT' || phase === 'DUSK') {
    return {
      key: 'night',
      accent1: '#22D3EE',
      accent2: '#818CF8',
      glowColor: 'rgba(129, 140, 248, 0.22)',
      cardBorderHover: 'rgba(34, 211, 238, 0.28)',
      badgeBg: 'rgba(129, 140, 248, 0.16)',
    };
  }

  // Sunny / Clear Day
  return {
    key: 'sunny',
    accent1: '#38BDF8',
    accent2: '#FBBF24',
    glowColor: 'rgba(56, 189, 248, 0.24)',
    cardBorderHover: 'rgba(56, 189, 248, 0.32)',
    badgeBg: 'rgba(56, 189, 248, 0.16)',
  };
}

export function getFavoriteSummaryTheme(summary = {}) {
  const temp = Number(summary.temp ?? 20);
  const code = Number(summary.weather_code ?? 0);
  const slug = summary.condition_slug || 'clear-day';
  const isDay = summary.is_day === 1;

  if (slug === 'rain' || slug === 'thunderstorm' || (code >= 51 && code <= 67) || (code >= 80 && code <= 99)) {
    return {
      glow: 'rgba(45, 212, 191, 0.35)',
      rim: 'linear-gradient(90deg, rgba(45, 212, 191, 0.7), rgba(59, 130, 246, 0.55))',
    };
  }
  if (slug === 'snow' || temp < 6) {
    return {
      glow: 'rgba(103, 232, 249, 0.32)',
      rim: 'linear-gradient(90deg, rgba(103, 232, 249, 0.7), rgba(96, 165, 250, 0.55))',
    };
  }
  if (!isDay) {
    return {
      glow: 'rgba(129, 140, 248, 0.32)',
      rim: 'linear-gradient(90deg, rgba(34, 211, 238, 0.6), rgba(129, 140, 248, 0.65))',
    };
  }
  if (temp >= 28) {
    return {
      glow: 'rgba(251, 191, 36, 0.36)',
      rim: 'linear-gradient(90deg, rgba(251, 191, 36, 0.8), rgba(249, 115, 22, 0.65))',
    };
  }
  return {
    glow: 'rgba(56, 189, 248, 0.32)',
    rim: 'linear-gradient(90deg, rgba(56, 189, 248, 0.7), rgba(251, 191, 36, 0.55))',
  };
}

const STATUS_STYLE = {
  Ideal: { status: 'Ideal', dot: '#34D399', text: 'text-emerald-300' },
  Good: { status: 'Good', dot: '#22D3EE', text: 'text-cyan-300' },
  Fair: { status: 'Fair', dot: '#FBBF24', text: 'text-amber-300' },
  Poor: { status: 'Poor', dot: '#FB7185', text: 'text-rose-300' },
};

export function computeActivityComfort(weather) {
  const c = weather?.current || {};
  const w = weather?.wind || {};
  const p = weather?.precipitation || {};
  const a = weather?.atmosphere || {};
  const aqi = weather?.aqi || {};

  const temp = Number(c.temp ?? 22);
  const feels = Number(c.feels_like ?? temp);
  const rh = Number(c.humidity ?? 50);
  const dp = Number(c.dew_point ?? 12);
  const wind = Number(w.wind_speed ?? 10);
  const gusts = Number(w.wind_gusts ?? wind);
  const rainProb = Number(p.precip_prob ?? 0);
  const precip = Number(p.precipitation ?? 0);
  const cloud = Number(p.cloud_cover ?? 15);
  const vis = Number(a.visibility ?? 15);
  const usAqi = Number(aqi.us_aqi ?? 40);
  const isDay = c.is_day === 1;
  const code = Number(c.weather_code ?? 0);

  // 1. Outdoor & Walk
  let outdoor = 'Ideal';
  let outdoorReason = 'Pleasant temp and calm air.';
  if (code >= 95 || precip >= 3 || feels >= 40 || feels <= -5 || usAqi > 150) {
    outdoor = 'Poor';
    outdoorReason =
      usAqi > 150
        ? `Poor air quality (AQI ${usAqi}).`
        : precip >= 3 || code >= 95
        ? 'Wet or stormy weather outside.'
        : 'Extreme outdoor temperatures.';
  } else if (rainProb >= 45 || precip > 0.2 || wind >= 32 || feels >= 34 || feels <= 4 || usAqi > 100) {
    outdoor = 'Fair';
    outdoorReason =
      rainProb >= 45 || precip > 0.2
        ? 'Rain risk may interrupt walks.'
        : usAqi > 100
        ? `Moderate haze (AQI ${usAqi}).`
        : 'Warm, chilly, or breezy outside.';
  } else if (feels < 12 || feels > 29 || cloud > 80) {
    outdoor = 'Good';
    outdoorReason = 'Comfortable for errands and walks.';
  }

  // 2. Running
  let running = 'Ideal';
  let runningReason = 'Cool breathability and clean air.';
  if (code >= 95 || precip >= 2 || feels >= 35 || dp >= 23 || usAqi > 140) {
    running = 'Poor';
    runningReason =
      usAqi > 140
        ? `High particulates (AQI ${usAqi}).`
        : dp >= 23 || feels >= 35
        ? 'High heat stress and mugginess.'
        : 'Heavy rain or storm risk.';
  } else if (rainProb >= 40 || wind >= 28 || feels >= 29 || dp >= 19 || usAqi > 90) {
    running = 'Fair';
    runningReason =
      dp >= 19 || feels >= 29
        ? 'Warm or humid; pace slower.'
        : 'Breezy or hazy air conditions.';
  } else if (feels < 8 || feels > 24 || usAqi > 55) {
    running = 'Good';
    runningReason = 'Solid running conditions.';
  }

  // 3. Driving
  let driving = 'Ideal';
  let drivingReason = `Clear ${Math.round(vis)} km road visibility.`;
  if (vis < 2 || code >= 95 || precip >= 8 || gusts >= 65 || code === 45 || code === 48) {
    driving = 'Poor';
    drivingReason = vis < 2 || code === 45 || code === 48 ? 'Low fog or mist visibility.' : 'Heavy rain or storm gusts.';
  } else if (vis < 8 || precip > 0.3 || gusts >= 42 || code >= 71) {
    driving = 'Fair';
    drivingReason = precip > 0.3 ? 'Wet roads; allow extra braking.' : 'Reduced sight or crosswinds.';
  } else if (vis < 14 || rainProb >= 40) {
    driving = 'Good';
    drivingReason = 'Good visibility across open roads.';
  }

  // 4. Stargazing
  let stargazing = 'Ideal';
  let stargazingReason = 'Clear dark sky for stars.';
  if (isDay) {
    stargazing = cloud < 30 ? 'Good' : 'Fair';
    stargazingReason = cloud < 30 ? 'Clear skies expected after sunset.' : `${cloud}% cloud cover right now.`;
  } else if (cloud > 65 || precip > 0 || vis < 6) {
    stargazing = 'Poor';
    stargazingReason = `${cloud}% cloud cover blocks stars.`;
  } else if (cloud > 30 || rh > 82) {
    stargazing = 'Fair';
    stargazingReason = 'Partial clouds or light horizon haze.';
  } else if (cloud > 12) {
    stargazing = 'Good';
    stargazingReason = 'Mostly clear night sky.';
  }

  return [
    { id: 'outdoor', label: 'Outdoor & Walk', ...STATUS_STYLE[outdoor], reason: outdoorReason },
    { id: 'running', label: 'Running', ...STATUS_STYLE[running], reason: runningReason },
    { id: 'driving', label: 'Driving', ...STATUS_STYLE[driving], reason: drivingReason },
    { id: 'stargazing', label: 'Stargazing', ...STATUS_STYLE[stargazing], reason: stargazingReason },
  ];
}

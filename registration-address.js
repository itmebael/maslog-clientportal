/* Philippine address lists provided by https://psgc.gitlab.io/api/. */
(() => {
  const fields = ["Region", "Province", "City", "Barangay"].map(name => document.getElementById(`address${name}`));
  const [region, province, city, barangay] = fields;
  const status = document.getElementById("addressStatus");
  const retry = document.getElementById("retryAddress");
  const prompts = ["Select region", "Select region first", "Select province first", "Select city / municipality first"];
  let version = 0;
  let retryAction;
  const regionNumbers = {
    "01": "I", "02": "II", "03": "III", "04": "IV-A", "17": "IV-B",
    "05": "V", "06": "VI", "07": "VII", "08": "VIII", "09": "IX",
    "10": "X", "11": "XI", "12": "XII", "16": "XIII"
  };
  const regionOrder = [
    "01", "02", "03", "04", "17", "05", "06", "07", "08", "09",
    "10", "11", "12", "16", "13", "14", "15"
  ];

  function optionLabel(field, row) {
    const number = field === region ? regionNumbers[String(row.code).slice(0, 2)] : null;
    if (!number) return row.name;
    // The API may already include a region number in parentheses or as a prefix.
    const name = row.name.replace(/\s*\(Region\s+[^)]+\)/gi, "")
      .replace(/^Region\s+[IVX]+(?:-[AB])?\s*[-\u2013\u2014:]\s*/i, "").trim();
    return `Region ${number} \u2014 ${name}`;
  }

  function reset(index) {
    fields.slice(index).forEach((field, offset) => {
      field.replaceChildren(new Option(prompts[index + offset], ""));
      field.disabled = true;
    });
  }

  async function fetchList(path) {
    const response = await fetch(`https://psgc.gitlab.io/api/${path}/`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Address list unavailable");
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid address list");
    return rows;
  }

  function populate(field, rows, prompt) {
    field.replaceChildren(new Option(prompt, ""));
    rows.sort((a, b) => {
      if (field === region) {
        const rank = row => {
          const index = regionOrder.indexOf(String(row.code).slice(0, 2));
          return index < 0 ? regionOrder.length : index;
        };
        const difference = rank(a) - rank(b);
        if (difference) return difference;
      }
      return a.name.localeCompare(b.name);
    }).forEach(row => {
      field.add(new Option(optionLabel(field, row), row.code));
    });
    field.disabled = false;
  }

  async function load(index, path, action) {
    const requestVersion = ++version;
    reset(index);
    retry.hidden = true;
    status.textContent = "Loading address options...";
    try {
      const rows = await fetchList(path);
      if (requestVersion !== version) return;
      const options = index === 2 && province.value === "none" ? rows.filter(row => !row.provinceCode) : rows;
      if (!options.length && index !== 1) throw new Error("Empty address list");
      populate(fields[index], options, `Select ${["region", "province", "city / municipality", "barangay"][index]}`);
      // NCR has no provinces. Include province-independent cities in other regions too.
      if (index === 1) {
        const cities = await fetchList(`regions/${region.value}/cities-municipalities`);
        if (requestVersion !== version) return;
        const independent = cities.filter(row => !row.provinceCode);
        if (independent.length) province.add(new Option("No province (independent city / NCR)", "none"));
        if (!rows.length && independent.length) {
          province.value = "none";
          populate(city, independent, "Select city / municipality");
        }
      }
      status.textContent = "Select your address in order: Region, Province, City / Municipality, Barangay.";
    } catch (error) {
      if (requestVersion !== version) return;
      reset(index);
      status.textContent = "Could not load address options. Check your connection and retry.";
      retryAction = action;
      retry.hidden = false;
    }
  }

  const loadRegions = () => load(0, "regions", loadRegions);
  const loadProvinces = () => {
    if (!region.value) { ++version; reset(1); return; }
    return load(1, `regions/${region.value}/provinces`, loadProvinces);
  };
  const loadCities = async () => {
    if (!province.value) { ++version; reset(2); return; }
    const path = province.value === "none"
      ? `regions/${region.value}/cities-municipalities`
      : `provinces/${province.value}/cities-municipalities`;
    await load(2, path, loadCities);
  };
  const loadBarangays = () => {
    if (!city.value) { ++version; reset(3); return; }
    return load(3, `cities-municipalities/${city.value}/barangays`, loadBarangays);
  };
  region.addEventListener("change", loadProvinces);
  province.addEventListener("change", loadCities);
  city.addEventListener("change", loadBarangays);
  retry.addEventListener("click", () => retryAction?.());
  window.RegistrationAddress = {
    getValue() {
      if (fields.some(field => field.disabled || !field.value)) throw new Error("Please select your complete address: Region, Province, City / Municipality, Barangay");
      return Object.fromEntries(fields.map((field, index) => [
        ["region", "province", "city", "barangay"][index],
        { code: field.value === "none" ? null : field.value, name: field.selectedOptions[0].textContent }
      ]));
    }
  };
  loadRegions();
})();

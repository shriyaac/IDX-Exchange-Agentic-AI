# Schema annotation: field-usage notes

Which columns of the two MLS tables this project uses, what they mean, where they are used, and
the data quirks found along the way. Database: `idx_exchange` (MariaDB 10.11), read through the
read-only `idx_user` login.

---

## `rets_property`: active listings (55,212 rows)

The live search table. Many search fields use **IDX legacy names** (`L_…`, `LM_…`) instead of
readable RESO names, so the mapping below matters.

| Column | Meaning | Used in | Notes |
|---|---|---|---|
| `L_ListingID` | Internal listing ID | every search, embeddings, sessions | The key for embeddings and recommendations. **Not unique:** some listings appear twice, so results are de-duplicated on this column (`orchestrate.mjs`, `recommend.py`, `embed_listings.py`). |
| `L_DisplayId` | MLS number shown to users | listing cards, `recommend.py` lookup | Users say "MLS# 1176489384". `recommend.py` accepts either this or `L_ListingID`. |
| `L_Status` | Listing status | every search | Always filtered to `'Active'`. |
| `L_Address`, `L_City`, `L_Zip` | Address parts | cards, city filter, city list for `findCity()` | `L_Address` is sometimes NULL, shown as "(address not listed)". |
| `L_SystemPrice` | **List price** | price filter (`maxPrice`), sorting, recommendations, comp check | Results are sorted cheapest first. |
| `L_Keyword2` | **Bedrooms** | `beds` filter (at least N), cards, recommendations | `0` means a studio, not missing data. |
| `LM_Dec_3` | **Bathrooms** | `baths` filter, cards | Decimal (2.5 = two full + one half bath). |
| `LM_Int2_3` | **Living area (sq ft)** | `sqft` filter, cards, comp check, recommendations | Sometimes NULL; the comp check then says "not enough details". |
| `L_Type_` | Property type | `type` filter | Values like `SingleFamilyResidence`, `Condominium`, `Townhouse` (the Week 2 parser maps "single family", "condo", "townhome"). No land listings. |
| `PoolPrivateYN` | Private pool | `pool` filter, cards | Stored as the text `'1'` for yes, not `True`. |
| `ViewYN` | Has a view | `hasView` filter, cards | Also `'1'` for yes. |
| `L_Remarks` | Agent's free-text description | **semantic search embeddings**, recommendation semantic score, result snippets | The only place style and feel live ("quiet cul-de-sac", "remodeled kitchen"). Contains `\r` line breaks, cleaned before display. |
| `YearBuilt` | Year built | embedding text, cards (Week 3) | |
| `DaysOnMarket` | Days listed | cards | |
| `PhotoCount` | Number of photos | cards | |
| `AssociationFee`, `FireplaceYN`, `LMD_MP_Latitude`, `LMD_MP_Longitude`, `LA1_UserFirstName`, `LA1_UserLastName`, `LO1_OrganizationName` | HOA fee, fireplace, map position, listing agent and office | selected by `searchActiveListings()` | Returned with results, not yet shown in WhatsApp cards. |

---

## `california_sold`: sold transactions (98,552 rows, 46 columns)

The comps and market-analytics table. Column names follow the **RESO / Trestle standard**, so
they are readable.

| Column | Meaning | Used in | Notes |
|---|---|---|---|
| `ClosePrice` | Final sale price | every market statistic, comps, weekly report | |
| `ListPrice` | Asking price at sale | list-to-close ratio, report | **List-to-close ratio = ClosePrice / ListPrice** (above 100% = sold over asking). |
| `OriginalListPrice` | First asking price | sold comps (Week 3) | Could measure price cuts; not used in statistics yet. |
| `CloseDate` | Date the sale closed | every date window, monthly trend | Data covers **March–September 2026**. **4 typo rows** are dated 2028–2072, so every query also requires `CloseDate <= CURDATE()`. |
| `City`, `PostalCode` | Location | every query (by city), city list | Joined to `rets_property` by city name. |
| `PropertyType` | Residential, lease, land… | every statistic | Always filtered to `'Residential'`. |
| `PropertySubType` | Condo, single family… | sold comps cards | |
| `LivingArea` | Sq ft | price per sq ft, comp size band (±20%) | Some rows are 0 or NULL, so divisions use `NULLIF(LivingArea, 0)`. |
| `DaysOnMarket` | Days from listing to contract | average and median DOM, report | |
| `BedroomsTotal`, `BathroomsTotalInteger` | Beds and baths | sold comps, weekly report | |
| `UnparsedAddress` | Full address | sold comps, weekly report | |
| `ListingKey` | Transaction ID | sold comps | Can be matched to `CAST(rets_property.L_ListingID AS UNSIGNED)`. |
| `ListAgentFullName`, `ListOfficeName`, `BuyerOfficeName` | Agents and offices | sold comps (Week 3) | |

---

## How the two tables work together

| Feature | `rets_property` | `california_sold` |
|---|---|---|
| Market summary | `COUNT(*)` of active listings in the city (inventory) | everything else |
| Comp price check | the listing's `LM_Int2_3` and `L_SystemPrice` | average `ClosePrice / LivingArea` of sales within ±20% of its size in the last 6 months, times its sq ft |
| Recommendations | candidates and their embeddings | comp check on each result |
| Weekly market report | active listing count | key numbers, monthly trend, 5 most recent sales |
| Mixed questions | listings | trend or summary |

**Join pattern:** by city (and optionally postal code) for market-level analysis;
`CAST(rets_property.L_ListingID AS UNSIGNED) = california_sold.ListingKey` for a specific property.

## Rules applied to every query

- Parameterized values only (`?` / `%s`): user text is never pasted into SQL.
- At most **50 rows** per query (`LIMIT`), the handbook's safety rule.
- Read-only login: `idx_user` has `SELECT` only.

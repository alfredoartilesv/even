# Stories: app against the canvas (23 Dec 2026)

All 77 stories of the Even: redesign canvas were run in the app (web build, phone size, invented
data), step by step as the canvas tells them, each tap aimed at what the canvas says to tap. Each
story's screens were then set beside its canvas board. Below, by screen: what the app does not do
(an interaction missing or different), then what looks different. Status: **open** unless marked fixed.

Summary, after the rebuild (23 Dec 2026, PR #214): Today, Food, Meal prep, Weight and activities,
How I feel, the Settings menu and Targets follow the canvas; what is still open is marked below.
Profile, About and the account pages (X3 to X5) still show the 1.x screens.

## Today (S01–S15, M01, M02, G01)

| # | What | Stories |
|---|---|---|
| T1 | The date reads "Today"; the canvas always writes the day, "Wed 23 Dec" **Fixed.** | all |
| T2 | Viewing a past day, the first period button reads "Day", not "Today" **Fixed.** | S10, S14 |
| T3 | 7 days and 4 weeks end yesterday on the canvas ("16–22 Dec"); the app ends today **Fixed.** | S07–S09, S12 |
| T4 | Range dates are written "16–22 Dec", "25 Nov–22 Dec" (one month name when shared) **Fixed.** | S07–S11 |
| T5 | A day opened in 7 days: each macro shows "average 105" under it, not a tick **Fixed.** | S08 |
| T6 | A day or week picked: the watch numbers below follow it (that day, that week) | S08, S09 |
| T7 | No slider on the eaten and burned chart: sliding shows the figures at that hour, with a cursor and the time | S04 |
| T8 | Sync dots on the burned line, the sync button amber when Garmin did not sync | S03, S06 |
| T9 | Latest, open: the label reads "Hide" with the chevron up; an entry tapped in the list opens its macros, note and "Change it in Food" **Fixed.** | S05 |
| T10 | Choose dates: title, month arrows, a button that says what it will show ("Pick a day", "Show 1 Dec", "Show 1–20 Dec"); more than 10 days shows weeks | S11 |
| T11 | The bell: a red count on it; portions about to go off are notices too ("goes off tomorrow") | S13, S15 |
| T12 | Macro bars stay ink when over (the app turns them orange) **Fixed.** | S01, S02 |

## Food (A01–A12)

| # | What | Stories |
|---|---|---|
| F1 | Add comes before search in the header **Fixed.** | all |
| F2 | The date reads the day, not "Today" (as T1) **Fixed.** | all |
| F3 | Entry sheet: Change is a pencil beside the name (the owner: Change only edits the name); Remove full width **Fixed.** | A02–A04, A11 |
| F4 | The When sheet has Cancel at the top right **Fixed.** | A11 |
| F5 | Moving an entry says "Moved to Sat 19 Dec, 15:45" with Undo | A11 |
| F6 | Add list: each usual food reads "10 times, P 3 C 5 F 3"; a drink "24 times" or "4 times, €3.50" **Fixed.** | A05, A06 |
| F7 | New drink form: Name; Calories and When side by side; Price, € (no ml or alcohol) **Fixed.** | A06 |
| F8 | New food form: Name; Calories and When; Protein, Carbs, Fat **Fixed.** | A12 |
| F9 | Year in Food (the owner, 24 Dec: Food was missing its year): the calendar year from the first entry, month by month; a month tapped opens on its own; drinks week by week **Fixed.** | A10 |
| F10 | 7 days, 4 weeks and Year: the average on top counted food alone while the rows under it, and the target line across them, counted drinks too; now both count drinks, with "Food 1,993, drinks 121" under the figure **Fixed.** | A08–A10 |

## Meal prep (M03–M19): rebuild to the canvas

| # | What | Stories |
|---|---|---|
| P1 | Ready opens on "5 meals planned" (or "0 portions ready" with Cook next as a list of recipes when nothing is cooked) **Fixed.** | M01–M07 |
| P2 | Each planned meal is a block in its recipe's colour with its kcal; past meals read "Passed", empty ones "Free"; frozen ones carry the snowflake badge top right and "Thaw Fri 25" **Fixed.** | M03, M04, M11, M16 |
| P3 | Spare: "2 Carne y boniato" with its colour, "Freezer, by 20 Mar" **Fixed.** | M03, M12 |
| P4 | Portion sheet: full name; "In the fridge" chip, "Cooked Tue 22, eat by Sat 26"; Calories, Protein, Carbs, Fat; "Planned for Thu 24 dinner" with Skip meal; a bar "Leaves 1,011 kcal today"; I ate it (full width); Freeze or Thaw in fridge; Throw away **Fixed.** | M02, M03, M12, M16, M17 |
| P5 | Recipes: a list (colour, name, four figures); a tap opens the recipe sheet: Change, Delete; macros; "Fridge 4 days, freezer 90. Thaws in 24 h."; "For 6 portions" with the ingredients; Add to shopping and I cooked it **Fixed.** | M05, M07, M19 |
| P6 | Add a recipe: two steps, "New recipe 1 of 2" (name, one portion's macros, portions and fridge and freezer days with − +), then "Ingredients 2 of 2" (name and amount per row, Add ingredient, steps), Save recipe, "Recipe added" with Undo **Fixed.** | M10, M19 |
| P7 | I cooked it: "4 in the fridge, 2 frozen" with Change and Undo, and Ready shows the plan **Fixed.** | M07 |
| P8 | Shopping: each list as a row ("5 to buy"), New list, then the year's spending: "€31.12 3 trips in 2026", a bar per month (tap one: "2 trips in Nov"), the trips below with shop, day and total **Fixed.** | M08, M13, M18 |
| P9 | A list: back, its name with a pencil, "5 to buy" large with Edit (Remove per row), tick rows with amounts, Add an item, "Checkout, 3 items" **Fixed.** | M06, M09, M15 |
| P10 | Checkout: Shop (the last one, a list to pick), Total on the receipt, "Delete the list after" with "4 items not bought", Save; "Saved, €13.82 at Dia" with Undo **Fixed.** | M06 |
| P11 | A trip: its day, Shop and Total side by side, Save, Remove, "What you bought is saved from now on" **Fixed.** | M08, M18 |
| P12 | Settings › Meal prep: how long a thawed portion lasts, − + | M14 |

## Weight and activities (O04, O07, O08, O10, O25)

| # | What |
|---|---|
| W1 | Header: back and the owner's name ("Alfredo"), Add weight at the top right on Weight **Fixed.** |
| W2 | Activities: 7 days, 4 weeks, Year with a date row and arrows; "108 km, 18 runs since 26 Oct, 11h 44m"; dots coloured by month (December, Late November, Before) with axes 5 km, 6 km, 7 km; the longest run below **Fixed.** |
| W3 | A run tapped: its card opens under the chart: day and time, Distance, Time, Pace, Calories, Heart avg and max, Climb, aerobic and anaerobic effect; tap another dot to change, an empty spot to hide **Fixed.** |
| W4 | Weight: Month or Year with a date row and arrows (tap the date: a month or year picker); "84.5 kg, On 9 Dec. 4.5 kg to 80"; the line with its high and low, the goal dotted, first and last day; Weigh-ins with the change from the one before **Fixed, but tapping the date does not open a month or year picker yet: the arrows move.** |
| W5 | Add weight: − 84.5 + (starts at the last weight), "Today, 14:50" with the clock, Save; "84.5 kg saved" with Undo **Fixed.** |

## How I feel (G01, G02, G04)

| # | What |
|---|---|
| H1 | Each day coloured by energy (darker more), an orange dot when there were drinks the day before; today ringed; a legend Low to High **Fixed.** |
| H2 | Under the month: Today with Mood and Energy to fill in (or the day picked: "Sun 15 Nov, Mood 5 of 5, Energy 1 of 5, Change, 9 drinks the day before, slept 6h 17m") **Fixed.** |
| H3 | Energy after no drinks against after drinks, two bars **Fixed.** |
| H4 | The month title opens "Choose a month or year": months with their check-in counts, All of 2026, Today **Fixed.** |

## Settings (O05, O06, O09, O11–O17, O20–O24, O26, G03, G05)

| # | What |
|---|---|
| X1 | Settings: back and "Settings"; the backup banner with a dark Back up; groups Your health (Profile "Alfredo, 173 cm", Targets "1,800 kcal a day", How I feel "Last check-in 22 Nov", Meal prep "Thawed lasts 3 days", Friends "Nobody yet"), Data (Connections, Sync and devices "2 devices", Privacy and data), App (About "Version, auto theme", Admin) **Fixed, but there is no Meal prep row (no setting for it yet, P12), and Friends and Sync rows say signed in or not rather than counts.** |
| X2 | Targets: the macro split bar (Protein 29 %, Carbs 37 %, Fat 34 %) with "Your macros add up to 1,850, 50 over your calories"; Your goals with Edit (− value + per goal; in Edit, the number typed and Remove, Done); Choose goals **Fixed.** |
| X3 | Profile: picture and Choose picture; Name; Birth date as a row that opens the calendar with a month and year picker ("Save 14 Jun 1999"); Sex as Female / Male; Height − 173 cm + with cm / ft + in; Weight kg / lb; Activity − Moderate +; Weight a week − −0.5 kg +; Your estimates (Suggested, Daily energy, At rest, BMI, Healthy weight, Protein). No Save profile: it saves by itself |
| X4 | About: Dark, Light or the phone's |
| X5 | Privacy, Connections, Sync and devices, Friends, Admin: to rebuild to their boards; their account steps need the Even account to try |
| X6 | On the web (direction A, chosen 24 Dec): the wide Settings shows the menu with Targets beside it, without the old overview cards; Activities and weight, How I feel and Settings have no back arrow there, since the side menu holds them **Fixed.** |

## Not in the app, by decision

- O02, O18, O19 PIN and Face ID: set aside by the owner.
- O03 First use: in the phone app, done in 2.0.

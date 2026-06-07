suppressPackageStartupMessages({
  library(readabs)
  library(jsonlite)
  library(dplyr)
})

# Read single-line JSON from stdin
input_json <- readLines(con = file("stdin"), n = 1, warn = FALSE)
input <- fromJSON(input_json, simplifyDataFrame = FALSE)
command <- input$command
params <- input$params

# Cache path
abs_cache <- Sys.getenv("ABS_CACHE_PATH",
  unset = file.path(Sys.getenv("HOME"), ".readabs-mcp", "cache"))
dir.create(abs_cache, recursive = TRUE, showWarnings = FALSE)
Sys.setenv(R_READABS_PATH = abs_cache)

MAX_ROWS <- if (!is.null(params$max_rows)) as.integer(params$max_rows) else 1000L

emit <- function(x) {
  cat(toJSON(x, auto_unbox = TRUE, digits = 10, na = "null", POSIXt = "ISO8601"))
  quit(status = 0, save = "no")
}

emit_error <- function(msg) emit(list(error = msg))

# Safely convert a data frame to a serialisable list, with row limits
df_result <- function(df, max_rows = MAX_ROWS) {
  is_datecol  <- function(x) inherits(x, "Date")
  is_posixcol <- function(x) inherits(x, "POSIXct") || inherits(x, "POSIXlt")
  is_labelled <- function(x) inherits(x, "haven_labelled")
  is_numver   <- function(x) inherits(x, "numeric_version")

  df <- df %>%
    mutate(across(where(is_datecol),  as.character)) %>%
    mutate(across(where(is_posixcol), as.character)) %>%
    mutate(across(where(is_labelled), as.character)) %>%
    mutate(across(where(is_numver),   as.character))

  total <- nrow(df)
  truncated <- total > max_rows
  if (truncated) df <- head(df, max_rows)

  list(
    data = df,
    total_rows = total,
    returned_rows = nrow(df),
    truncated = truncated
  )
}

tryCatch({
  result <- switch(command,

    # --- Discovery ---

    list_catalogues = {
      kw <- params$keyword
      if (!is.null(kw) && nchar(trimws(kw)) > 0) {
        df_result(search_catalogues(kw, refresh = FALSE))
      } else {
        cats <- show_available_catalogues(refresh = FALSE)
        list(catalogues = as.list(cats), count = length(cats))
      }
    },

    list_api_dataflows = {
      df_result(read_api_dataflows(), max_rows = 5000L)
    },

    get_api_datastructure = {
      if (is.null(params$id)) stop("id is required")
      df_result(read_api_datastructure(params$id), max_rows = 5000L)
    },

    list_files = {
      if (is.null(params$catalogue_string)) stop("catalogue_string is required")
      df_result(show_available_files(params$catalogue_string, refresh = FALSE))
    },

    check_latest_date = {
      d <- check_latest_date(
        cat_no = params$cat_no,
        series_id = params$series_id
      )
      list(latest_date = format(d, "%Y-%m-%d"))
    },

    # --- Time series (standard ABS spreadsheet format) ---

    get_catalogue = {
      if (is.null(params$cat_no) && is.null(params$series_id)) {
        stop("cat_no or series_id is required")
      }
      tables_arg <- if (!is.null(params$tables)) unlist(params$tables) else "all"
      df <- read_abs(
        cat_no    = params$cat_no,
        tables    = tables_arg,
        series_id = params$series_id,
        path      = abs_cache,
        show_progress_bars = FALSE,
        check_local = TRUE
      )
      result <- df_result(df)
      result$series_count <- length(unique(df$series_id))
      result$date_range   <- c(format(min(df$date, na.rm = TRUE)),
                                format(max(df$date, na.rm = TRUE)))
      result$series_types <- as.list(unique(df$series_type))
      result$frequencies  <- as.list(unique(df$frequency))
      result
    },

    # --- ABS.Stat API ---

    get_api = {
      if (is.null(params$id)) stop("id is required")
      datakey_arg <- if (!is.null(params$datakey) && length(params$datakey) > 0)
        params$datakey else NULL
      df <- read_api(
        id           = params$id,
        datakey      = datakey_arg,
        start_period = params$start_period,
        end_period   = params$end_period
      )
      df_result(df)
    },

    # --- Convenience wrappers ---

    get_cpi = {
      freq <- if (!is.null(params$frequency)) params$frequency else "quarterly"
      df <- read_cpi(
        frequency = freq,
        path      = abs_cache,
        show_progress_bars = FALSE
      )
      df_result(df)
    },

    get_awe = {
      df <- read_awe(
        wage_measure = if (!is.null(params$wage_measure)) params$wage_measure else "awote",
        sex          = if (!is.null(params$sex))          params$sex          else "persons",
        sector       = if (!is.null(params$sector))       params$sector       else "total",
        state        = if (!is.null(params$state))        params$state        else "all",
        path         = abs_cache,
        show_progress_bars = FALSE
      )
      df_result(df)
    },

    # --- Data cubes (non-standard format, returns path then reads Excel) ---

    get_data_cube = {
      if (is.null(params$catalogue_string)) stop("catalogue_string is required")
      if (is.null(params$cube))             stop("cube is required")
      xl_path <- download_abs_data_cube(
        catalogue_string = params$catalogue_string,
        cube             = params$cube,
        path             = abs_cache
      )
      sheets <- readxl::excel_sheets(xl_path)
      # Read first data sheet (skip Contents/Index/Notes/Cover sheets)
      data_sheets <- sheets[!grepl("^(Contents|Index|Notes|Cover)", sheets, ignore.case = TRUE)]
      if (length(data_sheets) == 0) data_sheets <- sheets[1]
      df <- readxl::read_excel(xl_path, sheet = data_sheets[1])
      result <- df_result(df)
      result$file_path  <- xl_path
      result$sheets     <- as.list(sheets)
      result$read_sheet <- data_sheets[1]
      result
    },

    stop(paste("Unknown command:", command))
  )

  emit(result)

}, error = function(e) {
  emit_error(conditionMessage(e))
})

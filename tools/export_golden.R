# export_golden.R — R 버전(정답 기준)의 2026 예시 결과를 웹 테스트용 기준 파일로 뽑는다.
# 실행 (웹 프로젝트 폴더에서):  Rscript tools/export_golden.R [R 프로젝트 폴더]
#   기본 R 프로젝트 폴더 = ../student-council-finance
# 만드는 것 (fixtures/):
#   inputs/  R 프로젝트의 익명 예시 입력 그대로 (기준표 CSV, 통장 CSV, 정리 기록, 정답표, 영수증 읽은 결과)
#   golden/  R 이 계산한 결과 JSON 과 한글 결산안 9부 (hwpx)
# 예시 데이터는 이름을 '학생01' 형식으로 바꾼 사본이다. 실명 파일(data/raw, data/private)은 읽지 않는다.

args <- commandArgs(trailingOnly = TRUE)
fa <- grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)
WEB <- normalizePath(file.path(if (length(fa)) dirname(sub("^--file=", "", fa[1])) else "tools", ".."), winslash = "/")
RPROJ <- normalizePath(if (length(args)) args[1] else file.path(WEB, "..", "student-council-finance"), winslash = "/")
if (!file.exists(file.path(RPROJ, "R", "00_setup.R"))) stop("R 프로젝트를 찾지 못했습니다: ", RPROJ, call. = FALSE)

options(scf.root = RPROJ, scipen = 99)
source(file.path(RPROJ, "R", "00_setup.R"), encoding = "UTF-8")
for (f in sort(list.files(file.path(RPROJ, "R"), pattern = "^[0-9]{2}_.*[.]R$", full.names = TRUE)))
  if (basename(f) != "00_setup.R") source(f, encoding = "UTF-8")
if (!requireNamespace("jsonlite", quietly = TRUE)) stop("jsonlite 패키지가 필요합니다.", call. = FALSE)

EX <- file.path(RPROJ, "data", "example_2026")
OUT_IN <- file.path(WEB, "fixtures", "inputs"); OUT_G <- file.path(WEB, "fixtures", "golden")
unlink(c(OUT_IN, OUT_G), recursive = TRUE)
for (d in file.path(OUT_IN, c("config", "bank"))) dir.create(d, recursive = TRUE)
dir.create(file.path(OUT_G, "hwpx"), recursive = TRUE)

# ---- 입력 사본 ----
invisible(file.copy(list.files(file.path(EX, "config"), "[.]csv$", full.names = TRUE), file.path(OUT_IN, "config")))
invisible(file.copy(list.files(file.path(EX, "bank"), full.names = TRUE), file.path(OUT_IN, "bank")))
invisible(file.copy(file.path(EX, "assignments.csv"), OUT_IN))
invisible(file.copy(file.path(EX, "receipts_key.csv"), OUT_IN))
invisible(file.copy(file.path(EX, "receipts", "영수증_읽은결과.csv"), file.path(OUT_IN, "receipts_read.csv")))
invisible(file.copy(file.path(RPROJ, "reference", "answer_key.csv"), OUT_IN))

# ---- JSON 도우미: 날짜시간은 'YYYY-MM-DDTHH:MM:SS'(현지 시각), 숫자는 자리수 그대로 ----
plain <- function(x) {
  if (is.data.frame(x)) {
    for (n in names(x)) if (inherits(x[[n]], "POSIXt")) x[[n]] <- format(x[[n]], "%Y-%m-%dT%H:%M:%S")
    for (n in names(x)) if (inherits(x[[n]], "Date")) x[[n]] <- format(x[[n]])
    rownames(x) <- NULL
    return(x)
  }
  if (inherits(x, "POSIXt")) return(format(x, "%Y-%m-%dT%H:%M:%S"))
  if (is.list(x)) return(lapply(x, plain))
  x
}
put <- function(x, name) jsonlite::write_json(plain(x), file.path(OUT_G, paste0(name, ".json")),
                                              auto_unbox = TRUE, digits = NA, na = "null", null = "null", pretty = FALSE)
bundles_out <- function(b) list(table = b, keys = attr(b, "keys"), odd = attr(b, "odd"))

# ---- 2026 예시 파이프라인 (main.R 과 같은 순서) ----
cfg <- load_config(file.path(EX, "config"))
stopifnot(length(validate_config(cfg)) == 0)
tx <- read_bank_dir(file.path(EX, "bank"), cfg)
asg <- load_assignments(file.path(EX, "assignments.csv"))
cls <- classify(tx, asg, cfg)
res <- apply_code_notes(add_remarks(settle_all(cls, cfg), cfg), asg)
ans <- compare_answers(res, read_csv_kr(file.path(RPROJ, "reference", "answer_key.csv")))

put(tx, "tx")
put(list(meta = attr(tx, "meta"), failed = attr(tx, "failed")), "tx_attrs")
put(summarise_accounts(tx), "accounts_summary")
put(lapply(split(tx, tx$account), function(t) { cb <- check_balance(t); list(ok = cb$ok, opening = cb$opening, closing = cb$closing) }), "balance_check")
put(find_duplicates(tx), "duplicates")
put(cls, "cls")
put(list(preauth_unpaired = attr(cls, "preauth_unpaired")), "cls_attrs")
put(unassigned_table(cls), "unassigned")
put(offset_candidates(cls), "offset_candidates")
put(lapply(res, function(r) r[c("unit", "lines", "detail", "book", "warnings", "recon", "pairs", "zero", "totals")]), "res")
put(summary_table(res), "summary")
put(new_codes_table(res), "new_codes")
put(raw_vs_settled(cls, res), "raw_vs_settled")
put(all_pairs(res), "pairs")
put(account_closure(cls, res), "closure")
put(season_check(tx, cfg, asg, cls, res, attr(tx, "failed")), "season_check")
put(doc_warnings(res), "doc_warnings")
put(ans, "answers")
put(bundles_out(find_bundles(cls, cfg)), "bundles")

# 아무것도 안 정한 학기 (새 학기 첫 화면과 같음)
cls0 <- classify(tx, empty_assignments(), cfg)
b0 <- find_bundles(cls0, cfg)
put(cls0, "cls_empty")
put(bundles_out(b0), "bundles_empty")

# 묶음만 정한 상태에서 남은 거래의 추천 행사·앞뒤 거래 (② 3 한 건씩)
bkeys <- unlist(attr(b0, "keys")[b0$묶음[b0$종류 != "자동으로 정해지는 거래"]])
cls_b <- classify(tx, asg[assign_key(asg) %in% bkeys, ], cfg)
left <- cls_b$tx_key[cls_b$행사출처 != "지정" & !grepl("^자동", cls_b$행사출처) & cls_b$처리 != "제외"]
put(lapply(stats::setNames(left, left), function(k) list(suggest = suggest_events(cls_b, k), nearby = nearby_tx(cls_b, k))),
    "suggestions_after_bundles")

# 영수증 맞추기 (R 이 미리 읽은 결과로, OCR 없이)
rkey <- read_csv_kr(file.path(EX, "receipts_key.csv"))
rc <- load_receipts(receipt_table_path(EX))
cls_r <- classify(tx, asg[!assign_key(asg) %in% rkey$거래키, ], cfg)
put(match_receipts(rc, cls_r, cfg), "receipts_match")
put(match_receipts(rc, cls0, cfg), "receipts_match_empty")

# 한글 결산안 9부
if (pkg_available("zip")) invisible(write_all_settlements_hwpx(res, cfg, file.path(OUT_G, "hwpx"), attr(tx, "meta")))

files <- list.files(file.path(RPROJ, "R"), "[.]R$", full.names = TRUE)
put(list(made = format(Sys.time(), "%Y-%m-%dT%H:%M:%S"), r_version = R.version.string,
         r_files = stats::setNames(as.list(unname(tools::md5sum(files))), basename(files)),
         answers = list(PASS = sum(ans$결과 == "PASS"), FAIL = sum(ans$결과 == "FAIL"), SKIP = sum(ans$결과 == "SKIP")),
         tx = nrow(tx), units = length(res)), "manifest")
cat(sprintf("기준 파일: %s (거래 %d건, 결산단위 %d개, 정답 대조 PASS %d · FAIL %d)\n",
            OUT_G, nrow(tx), length(res), sum(ans$결과 == "PASS"), sum(ans$결과 == "FAIL")))

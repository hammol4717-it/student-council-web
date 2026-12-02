# check_names.R — 웹 저장소에 실명·학번이 들어가지 않았는지 검사한다 (GitHub 에 올리기 전에 실행).
# 실행 (웹 프로젝트 폴더에서):  Rscript tools/check_names.R [R 프로젝트 폴더]
# R 프로젝트의 대응표(data/private)와 검사 함수(R/make_submission.R)를 그대로 쓴다. 이름은 화면에 쓰지 않는다.

args <- commandArgs(trailingOnly = TRUE)
fa <- grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)
WEB <- normalizePath(file.path(if (length(fa)) dirname(sub("^--file=", "", fa[1])) else "tools", ".."), winslash = "/")
RPROJ <- normalizePath(if (length(args)) args[1] else file.path(WEB, "..", "student-council-finance"), winslash = "/")
options(scf.root = RPROJ)
source(file.path(RPROJ, "R", "00_setup.R"), encoding = "UTF-8")
for (e in parse(file.path(RPROJ, "R", "make_submission.R"), encoding = "UTF-8"))     # 함수만 읽는다 (zip 을 만들지 않게)
  if (is.call(e) && identical(e[[1]], as.name("<-"))) eval(e, globalenv())

nm <- real_names(RPROJ)
if (!length(nm)) stop("대응표(data/private)가 없어 검사하지 못했습니다.", call. = FALSE)
f <- list.files(WEB, recursive = TRUE, all.files = TRUE, no.. = TRUE)
f <- f[!grepl("^(node_modules|dist|[.]git)/", f)]
hits <- vapply(file.path(WEB, f), count_names, 0L, names = nm)
bad <- which(!is.na(hits) & hits > 0)
if (length(bad)) {
  for (i in bad) message(sprintf("  %s — %d곳", f[i], hits[i]))
  stop("실명으로 보이는 글자가 있습니다. 위 파일을 고치세요.", call. = FALSE)
}
cat(sprintf("실명 검사: 이름 %d개 × 파일 %d개 (그림 등 %d개 건너뜀) — 나온 곳 없음\n", length(nm), sum(!is.na(hits)), sum(is.na(hits))))

/* Small 8-bit PCRE2 ABI. No JIT, filesystem, environment or implicit limit fallback.
 * The caller owns every compiled handle and passes binary subjects with lengths.
 * This engine is not PHP configuration, URL, warning or authorization semantics. */
#include <stdint.h>
#include <stdlib.h>
#define PCRE2_CODE_UNIT_WIDTH 8
#include "pcre2.h"

#if PCRE2_MAJOR != 10 || PCRE2_MINOR != 49
#error This ABI must be reviewed before changing the pinned PCRE2 version
#endif

typedef struct {
  pcre2_code *code;
  pcre2_match_data *data;
  pcre2_match_context *context;
  uint32_t options;
  uint32_t newline;
} Pattern;

static int last_error;
static uint32_t last_offset;
static uint32_t match_start;
static uint32_t match_end;
static uint32_t active_handles;

static void clear_error(void) {
  last_error = 0;
  last_offset = UINT32_MAX;
  match_start = UINT32_MAX;
  match_end = UINT32_MAX;
}

uint32_t pc_abi_version(void) { return 1; }
uint32_t pc_version(void) { return (PCRE2_MAJOR << 16) | PCRE2_MINOR; }
uint32_t pc_caseless_restrict(void) { return PCRE2_EXTRA_CASELESS_RESTRICT; }
int pc_error(void) { return last_error; }
uint32_t pc_error_offset(void) { return last_offset; }
uint32_t pc_match_start(void) { return match_start; }
uint32_t pc_match_end(void) { return match_end; }
uint32_t pc_active_handles(void) { return active_handles; }

void pc_release(Pattern *pattern) {
  if (!pattern) return;
  pcre2_match_context_free(pattern->context);
  pcre2_match_data_free(pattern->data);
  pcre2_code_free(pattern->code);
  free(pattern);
  active_handles--;
}

Pattern *pc_compile(const uint8_t *source, uint32_t length,
                    uint32_t options, uint32_t extra_options,
                    uint32_t max_pattern_length, uint32_t match_limit,
                    uint32_t depth_limit, uint32_t heap_limit_kib) {
  clear_error();
  pcre2_compile_context *compile_context = pcre2_compile_context_create(NULL);
  if (!compile_context) { last_error = PCRE2_ERROR_NOMEMORY; return NULL; }
  int status = pcre2_set_max_pattern_length(compile_context, max_pattern_length);
  if (!status) status = pcre2_set_compile_extra_options(compile_context, extra_options);
  if (status) {
    last_error = status;
    pcre2_compile_context_free(compile_context);
    return NULL;
  }
  int error;
  PCRE2_SIZE offset;
  pcre2_code *code = pcre2_compile(source, length, options, &error, &offset, compile_context);
  pcre2_compile_context_free(compile_context);
  if (!code) { last_error = error; last_offset = (uint32_t)offset; return NULL; }

  Pattern *pattern = calloc(1, sizeof(*pattern));
  if (!pattern) { pcre2_code_free(code); last_error = PCRE2_ERROR_NOMEMORY; return NULL; }
  pattern->code = code;
  pattern->data = pcre2_match_data_create_from_pattern(code, NULL);
  pattern->context = pcre2_match_context_create(NULL);
  /* A missing context must never silently select PCRE2's default limits. */
  if (!pattern->data || !pattern->context) {
    last_error = PCRE2_ERROR_NOMEMORY;
    goto fail;
  }
  status = pcre2_set_match_limit(pattern->context, match_limit);
  if (!status) status = pcre2_set_depth_limit(pattern->context, depth_limit);
  if (!status) status = pcre2_set_heap_limit(pattern->context, heap_limit_kib);
  if (!status) status = pcre2_pattern_info(code, PCRE2_INFO_ALLOPTIONS, &pattern->options);
  if (!status) status = pcre2_pattern_info(code, PCRE2_INFO_NEWLINE, &pattern->newline);
  if (status) { last_error = status; goto fail; }
  active_handles++;
  return pattern;

fail:
  pcre2_match_context_free(pattern->context);
  pcre2_match_data_free(pattern->data);
  pcre2_code_free(pattern->code);
  free(pattern);
  return NULL;
}

int pc_match(Pattern *pattern, const uint8_t *subject, uint32_t length,
             uint32_t offset, uint32_t options) {
  clear_error();
  int result = pcre2_match(pattern->code, subject, length, offset, options,
                         pattern->data, pattern->context);
  if (result == PCRE2_ERROR_NOMATCH) return 0;
  if (result <= 0) {
    last_error = result < 0 ? result : PCRE2_ERROR_INTERNAL;
    return last_error;
  }
  PCRE2_SIZE *positions = pcre2_get_ovector_pointer(pattern->data);
  match_start = (uint32_t)positions[0];
  match_end = (uint32_t)positions[1];
  return 1;
}

uint32_t pc_utf(Pattern *pattern) { return (pattern->options & PCRE2_UTF) != 0; }
uint32_t pc_crlf(Pattern *pattern) {
  return pattern->newline == PCRE2_NEWLINE_CRLF ||
         pattern->newline == PCRE2_NEWLINE_ANY ||
         pattern->newline == PCRE2_NEWLINE_ANYCRLF;
}

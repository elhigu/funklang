CC      ?= gcc
CFLAGS  ?= -O2 -std=c11 -Wall -Wno-unused-function -Wno-unused-variable \
           -fno-builtin-abs -Wno-builtin-declaration-mismatch
TARGET  := refrender

# The original Klang C sources (synthnodes.h) live in the gitignored exe_creator
# toolchain, a sibling of the funklang repo. Override AKLANG_EXE_CREATOR to point
# elsewhere; the default matches tools/external-paths.ts.
AKLANG_EXE_CREATOR ?= ../../../AmigaKlangGUI_V1-00/exe_creator

$(TARGET): refrender.c $(AKLANG_EXE_CREATOR)/synthnodes.h
	$(CC) $(CFLAGS) -I$(AKLANG_EXE_CREATOR) -o $@ refrender.c

clean:
	rm -f $(TARGET)
.PHONY: clean

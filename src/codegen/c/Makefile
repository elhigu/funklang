# funklang C export: builds the host renderer (any C99 compiler).
render: main.c synth.c synthnodes.h Iset.h Ilen.h Inst.h
	$(CC) -O2 -o render main.c

clean:
	rm -f render

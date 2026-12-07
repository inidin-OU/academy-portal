// Built once in the image to warm the build cache with the standard packages beginners use.
package main

import (
	"bufio"
	"errors"
	"fmt"
	"math"
	"math/rand"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

func main() {
	_ = bufio.NewScanner(os.Stdin)
	_ = errors.New("")
	fmt.Print("")
	_ = math.Pi
	_ = rand.Intn
	_ = slices.Sort[[]int]
	sort.Ints(nil)
	_ = strconv.Itoa(1)
	_ = strings.ToUpper("")
	_ = time.Now()
	_ = unicode.IsLetter('a')
}

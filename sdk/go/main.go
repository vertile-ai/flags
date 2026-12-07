package main

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/open-feature/go-sdk-contrib/providers/ofrep"
	"github.com/open-feature/go-sdk/openfeature"
)

func main() {
	provider := ofrep.NewProvider(os.Getenv("OFREP_ENDPOINT"),
		ofrep.WithBearerToken(os.Getenv("VERTILE_FLAGS_KEY")), ofrep.WithTimeout(500*time.Millisecond))
	if err := openfeature.SetProviderAndWait(provider); err != nil {
		panic(err)
	}
	defer openfeature.Shutdown()
	client := openfeature.NewClient("vertile")
	value, err := client.BooleanValue(context.Background(), "notes.create", false,
		openfeature.NewEvaluationContext("service", nil))
	fmt.Println(value, err)
}
